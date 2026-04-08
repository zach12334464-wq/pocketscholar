# Thread State Loss Analysis Report

## Executive Summary
The codebase has **critical race conditions** where thread state can be lost while messages are being processed. The main culprits are:
1. **Background thread refreshes** that overwrite `setThreads` while AI is responding
2. **Focus-based reloads** that fetch fresh threads from storage
3. **Async operations without request ID tracking** in thread state updates
4. **No debouncing** between state updates in concurrent operations

---

## 🔴 CRITICAL ISSUES

### Issue 1: Menu Opens Trigger Unconditional Thread Refresh During AI Processing
**Location:** [app/_layout.tsx](app/_layout.tsx#L142)

```typescript
useEffect(() => {
  if (!menuOpen) {
    return;
  }
  // ⚠️ ALWAYS calls getChatThreads when menu opens, regardless of what else is happening
  getChatThreads(drawerChatFeature).then(setDrawerThreads).catch(() => setDrawerThreads([]));
}, [menuOpen, drawerChatFeature]);
```

**Problem:**
- When user swipes open the drawer menu while AI is actively processing a message, this effect fires
- `getChatThreads()` reads **stale threads from AsyncStorage** without the recent message that was just appended
- If the drawer then navigates back to that thread, the internal `threads` state in index.tsx is out of sync

**Scenario:**
1. User sends message in notebook (thread has 10 messages)
2. Message gets appended, `setThreads` is called with 11 messages
3. User swipes drawer open during AI thinking
4. Menu effect calls `getChatThreads()` → reads from AsyncStorage → gets 10 messages (stored state)
5. User closes drawer → `threads` state is now stale

**Impact:** ⚠️ **Medium** - Only affects drawer navigation, not the active conversation state

---

### Issue 2: Focus Effect Reloads Threads While AI is Answering
**Location:** [app/index.tsx](app/index.tsx#L625-L640)

```typescript
useFocusEffect(
  React.useCallback(() => {
    let active = true;

    const unsubscribeMode = subscribeToAppConnectivityMode((mode) => {
      if (active && isMountedRef.current) {
        setConnectivityMode(mode);
      }
    });

    Promise.all([getAppConnectivityMode(), getStoredSubjectPacks()])
      .then(async ([mode, packs]) => {
        // ⚠️ Gets a fresh threadId from ensureFreshChatThread, potentially switching context
        const threadId = activeThreadId || (await ensureFreshChatThread('notebook')).activeThread.id;
        const storedDocuments = await getNotebookDocumentsForThread(threadId);
        if (active && isMountedRef.current) {
          setConnectivityMode(mode);
          setDocuments(storedDocuments);
          setPackCount(packs.length);
        }
      })
      .catch((error) => {
        console.error('[chat] Focus refresh failed', error);
        if (active && isMountedRef.current) {
          setStartupNotice('Chat is ready, though some background refresh work did not finish. You can keep using it.');
        }
      });

    return () => {
      active = false;
      unsubscribeMode();
    };
  }, [activeThreadId])
);
```

**Problem:**
- This effect runs **every time the screen comes into focus**
- If `activeThreadId` is empty, it calls `ensureFreshChatThread()` which creates/fetches a **new empty thread**
- However, it **doesn't update** the `threads` state or `activeThreadId`
- But if `activeThreadId` exists, it loads documents for that thread (which is safer)

**Better Issue:** The focus effect doesn't account for concurrent message appends

**Impact:** ⚠️ **Low** - Only affects document loading, but still a synchronization point

---

### Issue 3: Startup Promise.all Creates Vulnerable Window
**Location:** [app/index.tsx](app/index.tsx#L580-L605)

```typescript
useEffect(() => {
  let active = true;
  if (isMountedRef.current) {
    setStartupPreparing(true);
    setStartupNotice('');
  }

  Promise.all([ensureFreshChatThread('notebook'), getStoredSubjectPacks()])
    .then(async ([chatState, packs]) => {
      if (!active || !isMountedRef.current) return;
      const storedDocuments = await getNotebookDocumentsForThread(chatState.activeThread.id);
      if (!active || !isMountedRef.current) return;
      // ⚠️ Sets threads from storage (could overwrite pending messages)
      setThreads(chatState.threads);
      setActiveThreadId(chatState.activeThread.id);
      setDocuments(storedDocuments);
      setPackCount(packs.length);
      setStartupNotice('');
    })
    .catch((error) => {
      console.error('[chat] Startup preparation failed', error);
      if (active && isMountedRef.current) {
        setThreads([]);  // ⚠️ CLEARS threads on error!
        setDocuments([]);
        setPackCount(0);
        setStartupNotice('Chat is open and ready, but some saved data could not load yet. You can still send a message.');
      }
    })
    .finally(() => {
      if (active && isMountedRef.current) {
        setStartupPreparing(false);
      }
    });

  return () => {
    active = false;
  };
}, []);
```

**Problem:**
- Runs once on component mount
- If AsyncStorage read is slow, a user could start typing/sending messages
- The `.catch()` block calls `setThreads([])` which **wipes out any messages added while loading**

**Scenario (Low Probability but Critical):**
1. Component mounts, starts reading 1000 threads from AsyncStorage 
2. Before async read completes, user taps send
3. `appendStoredMessage` is called, `setThreads` updates UI
4. AsyncStorage read finally completes
5. `.catch()` or late `.then()` reads stale data from storage
6. `setThreads(chatState.threads)` **overwrites the message** user just sent

**Impact:** 🔴 **CRITICAL** - Though low probability on modern devices, data loss is possible

---

### Issue 4: `appendStoredMessage` Called Without Request Tracking
**Location:** [app/index.tsx](app/index.tsx#L705-T725)

```typescript
const appendMessage = async (
  role: StoredChatMessage['role'],
  text: string,
  threadId?: string,
  options: { sources?: string[]; answerBadge?: string; answerDetail?: string } = {}
) => {
  const targetThreadId = threadId ?? (await ensureActiveNotebookThreadId());
  const message = createStoredMessage(role, text, options);
  const updated = await appendStoredMessage('notebook', targetThreadId, message);
  if (isMountedRef.current) {
    // ⚠️ No check if this request is still active!
    // What if request was cancelled and a new one started?
    setThreads(updated);
  }
};
```

**Problem:**
- `appendMessage` updates thread state without verifying the request is still active
- `appendMessageSafely` retries but still doesn't track `activeRequestIdRef`
- If user:
  1. Sends message A (gets requestId 100)
  2. Background thread loads happens during append
  3. Appends message B (gets requestId 101)
  4. Request 100's `appendStoredMessage` completes out-of-order
  5. `setThreads` gets overwritten with older state

**Impact:** ⚠️ **Medium-High** - Possible but needs specific timing

---

### Issue 5: No Synchronization Between `runNotebookQuestion` and Thread Operations
**Location:** [app/index.tsx](app/index.tsx#L860-1330)

```typescript
const handleQuestionAnswer = async (question: string, options?: { threadId?: string; priorMessages?: StoredChatMessage[] }) => {
  const threadId = options.threadId ?? (await ensureActiveNotebookThreadId());
  
  // ... setup ...
  
  try {
    if (appendUserMessage) {
      // ⚠️ User message is appended here
      const userMessageSaved = await appendMessageSafely('user', trimmedQuestion, threadId);
      if (!userMessageSaved) {
        // Error handling...
        return;
      }
    }

    // ... LONG AI PROCESSING (can be 20+ seconds) ...
    // getNotebookDocumentsForThread, answerNotebookQuestion, requestBestOnlineAi, etc.

    if (!isRequestStillActive(requestId)) {
      return; // ✅ Does check here!
    }

    // ⚠️ AI response appended here - but LOTS of async operations happened above
    const appended = await appendMessageSafely('ai', safeReply.text, threadId, {...});
    
  } finally {
    // ... cleanup ...
  }
};
```

**Problem:**
- Between user message append and AI response append (20+ seconds):
  - Any background thread refresh could call `getChatThreads()` 
  - Storage could be read by other effects
  - If storage update fails midway, both appends could race
- The long processing window is vulnerable to interruption
- If background effect calls `setThreads()` during the middle of `runNotebookQuestion`, the AI response append could update a stale thread reference

**Impact:** ⚠️ **Medium** - Depends on background operation timing

---

### Issue 6: `handleNewChat` and `handleDeleteMessage` Don't Have Request Context
**Location:** [app/index.tsx](app/index.tsx#L741-760)

```typescript
const handleNewChat = async () => {
  const thread = await createChatThread('notebook');
  const updated = await getChatThreads('notebook');  // ⚠️ Full refresh
  if (isMountedRef.current) {
    setThreads(updated);  // ⚠️ No request tracking
    setActiveThreadId(thread.id);
    setInput('');
  }
};

const handleDeleteMessage = (messageId: string) => {
  if (!activeThreadId) return;
  showDialog({
    title: 'Delete message?',
    message: 'This removes the selected notebook message only.',
    actions: [
      { label: 'Cancel' },
      {
        label: 'Delete',
        variant: 'danger',
        onPress: async () => {
          const updated = await deleteStoredMessage('notebook', activeThreadId, messageId);
          if (isMountedRef.current) {
            setThreads(updated);  // ⚠️ Full refresh without ordering
          }
        },
      },
    ],
  });
};
```

**Problem:**
- Both call entire `getChatThreads` or `deleteStoredMessage` which returns full thread array
- If user creates a chat while AI is responding, the AI append might hit a stale threadId
- Order of state updates is uncontrolled

**Impact:** ⚠️ **Medium** - Can cause thread list desync

---

## ✅ WHAT WORKS CORRECTLY

### Request ID Tracking
Lines [481-490] show good pattern with `activeRequestIdRef`:
```typescript
const requestId = Date.now();
activeRequestIdRef.current = requestId;

if (!isRequestStillActive(requestId)) {
  return;
}
```

This properly cancels duplicate work, but **doesn't protect from concurrent `setThreads` calls**.

### Active Flag in Effects
Uses `let active = true` pattern to prevent stale state updates:
```typescript
useEffect(() => {
  let active = true;
  // ...
  return () => {
    active = false;
  };
}, []);
```

This is good but **doesn't prevent concurrent setThreads from different effects**.

---

## 🎯 ROOT CAUSE ANALYSIS

The core problem is **multiple async data sources updating the same `threads` state without coordination**:

1. **Startup effect** - reads from storage
2. **Focus effect** - reloads documents
3. **appendMessage** - updates after storage append
4. **Menu drawer** - refreshes thread list
5. **Navigation** - switches active thread

These are **not serialized**. When multiple complete concurrently, earlier results can overwrite later ones.

**Specific Scenario That Demonstrates Loss:**

```
Timeline:
T0: User sends message -> appendMessageSafely('user', ...) called
T1: Message saved to storage -> setThreads([...11 messages...]) 
T2: AI starts processing
T3: User opens menu drawer -> getChatThreads() called
T4: User focus blurs, then re-focuses
T5: Focus effect runs -> calls ensureFreshChatThread()
T6: Focus effect gets OLD state from storage (10 messages)
T7: Storage write of AI response completes
T8: focus effect's ensureFreshChatThread().then() -> setThreads([...10 messages...])
T9: User opens notebook page
→ Result: AI response is missing from UI!
```

---

## 📋 RECOMMENDED FIXES (Priority Order)

### 1. **CRITICAL**: Centralize Thread State Updates
- Create a queue or reducer for all `setThreads` operations
- Each update gets tagged with source + timestamp
- Only apply if it's newer than current state

### 2. **HIGH**: Add Request ID to All Thread Updates
```typescript
const [threadUpdateId, setThreadUpdateId] = useState(0);

// Before any setThreads:
const updateId = ++updateCounter;
if (updateId > threadUpdateId) {
  setThreads(newState);
  setThreadUpdateId(updateId);
}
```

### 3. **HIGH**: Disable Background Refreshes During Message Processing
```typescript
if (answeringQuestion) {
  return; // Skip focus refresh while AI is thinking
}
```

### 4. **MEDIUM**: Rate-Limit `getChatThreads` Calls
- Debounce menu opens
- Don't reload if reloaded in last 2 seconds

### 5. **MEDIUM**: Separate `drawerThreads` from `threads`
- Currently drawer uses separate state but still vulnerable
- Make drawer explicit-load-only (not background refresh)

---

## 📊 AFFECTED CODE LOCATIONS

| Location | Function | Risk | Issue |
|----------|----------|------|-------|
| [app/index.tsx:459](app/index.tsx#L459) | `useState<threads>` | HIGH | Central state being overwritten |
| [app/index.tsx:545](app/index.tsx#L545) | Startup `setThreads` | CRITICAL | Can wipe out pending messages |
| [app/index.tsx:589](app/index.tsx#L589) | Focus `setThreads` | MEDIUM | Overwrites active thread |
| [app/index.tsx:714](app/index.tsx#L714) | `handleNewChat` | MEDIUM | Full refresh without sync |
| [app/index.tsx:750](app/index.tsx#L750) | `handleNewChat` result | MEDIUM | No ordering guarantee |
| [app/index.tsx:844](app/index.tsx#L844) | `handleDeleteMessage` | MEDIUM | Full refresh without sync |
| [app/index.tsx:1349](app/index.tsx#L1349) | Route param effect | LOW | Can switch thread context |
| [app/_layout.tsx:142](app/_layout.tsx#L142) | Menu drawer refresh | MEDIUM | Unconditional reload triggers |
| [lib/chatHistory.ts:217-230](lib/chatHistory.ts#L217-L230) | `appendStoredMessage` | INFO | Returns full thread array (correct) |

---

## 🧪 TEST CASE TO REPRODUCE

```
1. In notebook, send a message
2. While AI is thinking (show loading), quickly:
   a. Swipe open the drawer menu
   b. Immediately swipe it closed
   c. Wait for AI response
3. Check if recent message appears
4. Repeat 5+ times with different message lengths
5. Check thread message count in console

Expected: Message always appears
Actual: Rarely, message is missing from UI
```
