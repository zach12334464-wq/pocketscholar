import * as Network from 'expo-network';
import { getGeminiApiKey, getGeminiModel } from './gemini';
import { getGroqApiKey, getGroqModel } from './groq';
import { getEffectiveOnlineAiProvider } from './onlineAiConfig';

export interface ChatCompletionMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type OnlineAiFailureReason =
  | 'offline'
  | 'missing_api_key'
  | 'invalid_api_key'
  | 'rate_limited'
  | 'request_timeout'
  | 'request_failed_network'
  | 'empty_response'
  | 'request_failed';

export type OnlineAiAttempt = {
  provider: 'groq' | 'gemini';
  model: string;
  reason: OnlineAiFailureReason;
  statusCode?: number;
};

export type OnlineAiProviderStatus = {
  ready: boolean;
  provider: 'groq' | 'gemini';
  model: string;
  apiKeyPresent: boolean;
  networkConnected: boolean;
  reason?:
    | 'offline'
    | 'missing_api_key';
};

export type OnlineAiSuccess = {
  ok: true;
  provider: 'groq' | 'gemini';
  model: string;
  text: string;
  attemptedProviders?: OnlineAiAttempt[];
};

export type OnlineAiFailure = {
  ok: false;
  provider: 'groq' | 'gemini';
  model: string;
  reason: OnlineAiFailureReason;
  statusCode?: number;
  attemptedProviders?: OnlineAiAttempt[];
};

export type OnlineAiResult = OnlineAiSuccess | OnlineAiFailure;

async function getProviderCredentials(provider: 'groq' | 'gemini') {
  return {
    model: provider === 'gemini' ? await getGeminiModel() : await getGroqModel(),
    apiKey: provider === 'gemini' ? await getGeminiApiKey() : await getGroqApiKey(),
  };
}

async function requestGroqAi(messages: ChatCompletionMessage[], maxTokens: number) {
  const apiKey = await getGroqApiKey();
  const model = await getGroqModel();

  if (!apiKey.trim()) {
    throw new Error('missing_api_key');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  let response: Response;
  try {
    response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: maxTokens,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timeout);
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('request_timeout');
    }
    throw new Error('request_failed_network');
  }
  clearTimeout(timeout);

  if (!response.ok) {
    if (response.status === 401) throw new Error('invalid_api_key');
    if (response.status === 429) throw new Error('rate_limited');
    throw new Error(`request_failed_${response.status}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('empty_response');
  }

  return content.trim();
}

function buildGeminiPrompt(messages: ChatCompletionMessage[]) {
  const systemMessages = messages.filter((message) => message.role === 'system').map((message) => message.content.trim());
  const chatMessages = messages.filter((message) => message.role !== 'system');
  const prefix = systemMessages.length > 0 ? `${systemMessages.join('\n\n')}\n\n` : '';

  return chatMessages.map((message) => `${message.role.toUpperCase()}: ${message.content.trim()}`).join('\n\n').trim()
    ? `${prefix}${chatMessages.map((message) => `${message.role.toUpperCase()}: ${message.content.trim()}`).join('\n\n')}\n\nASSISTANT:`
    : prefix.trim();
}

async function requestGeminiAi(messages: ChatCompletionMessage[], maxTokens: number) {
  const apiKey = await getGeminiApiKey();
  const model = await getGeminiModel();

  if (!apiKey.trim()) {
    throw new Error('missing_api_key');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  const prompt = buildGeminiPrompt(messages);

  let response: Response;
  try {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: prompt }],
          },
        ],
        generationConfig: {
          maxOutputTokens: maxTokens,
          temperature: 0.7,
        },
      }),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timeout);
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('request_timeout');
    }
    throw new Error('request_failed_network');
  }
  clearTimeout(timeout);

  if (!response.ok) {
    if (response.status === 400 || response.status === 401 || response.status === 403) throw new Error('invalid_api_key');
    if (response.status === 429) throw new Error('rate_limited');
    throw new Error(`request_failed_${response.status}`);
  }

  const data = await response.json();
  const content = data.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || '').join(' ').trim();
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('empty_response');
  }

  return content.trim();
}

export async function getOnlineAiStatus(): Promise<OnlineAiProviderStatus> {
  const network = await Network.getNetworkStateAsync();
  const provider = await getEffectiveOnlineAiProvider();
  const model = provider === 'gemini' ? await getGeminiModel() : await getGroqModel();
  const apiKey = provider === 'gemini' ? await getGeminiApiKey() : await getGroqApiKey();

  if (network.isConnected === false || network.isInternetReachable === false) {
    return {
      ready: false,
      provider,
      model,
      apiKeyPresent: Boolean(apiKey.trim()),
      networkConnected: false,
      reason: 'offline',
    };
  }

  if (!apiKey.trim()) {
    return {
      ready: false,
      provider,
      model,
      apiKeyPresent: false,
      networkConnected: true,
      reason: 'missing_api_key',
    };
  }

  return {
    ready: true,
    provider,
    model,
    apiKeyPresent: true,
    networkConnected: true,
  };
}

function normalizeOnlineAiFailure(provider: 'groq' | 'gemini', model: string, error: unknown): OnlineAiFailure {
  if (error instanceof Error) {
    if (
      error.message === 'offline' ||
      error.message === 'missing_api_key' ||
      error.message === 'invalid_api_key' ||
      error.message === 'rate_limited' ||
      error.message === 'request_timeout' ||
      error.message === 'request_failed_network' ||
      error.message === 'empty_response'
    ) {
      return {
        ok: false,
        provider,
        model,
        reason: error.message,
      };
    }

    const statusMatch = error.message.match(/^request_failed_(\d+)$/);
    if (statusMatch) {
      return {
        ok: false,
        provider,
        model,
        reason: 'request_failed',
        statusCode: Number(statusMatch[1]),
      };
    }
  }

  return {
    ok: false,
    provider,
    model,
    reason: 'request_failed',
  };
}

export async function requestOnlineAi(messages: ChatCompletionMessage[], maxTokens = 1024): Promise<OnlineAiResult> {
  const status = await getOnlineAiStatus();
  if (!status.ready) {
    return {
      ok: false,
      provider: status.provider,
      model: status.model,
      reason: status.reason ?? 'request_failed',
    };
  }

  try {
    const text =
      status.provider === 'gemini'
        ? await requestGeminiAi(messages, maxTokens)
        : await requestGroqAi(messages, maxTokens);

    return {
      ok: true,
      provider: status.provider,
      model: status.model,
      text,
    };
  } catch (error) {
    return normalizeOnlineAiFailure(status.provider, status.model, error);
  }
}

export async function requestBestOnlineAi(messages: ChatCompletionMessage[], maxTokens = 1024): Promise<OnlineAiResult> {
  const network = await Network.getNetworkStateAsync();
  const preferredProvider = await getEffectiveOnlineAiProvider();
  if (network.isConnected === false || network.isInternetReachable === false) {
    const model = preferredProvider === 'gemini' ? await getGeminiModel() : await getGroqModel();
    return {
      ok: false,
      provider: preferredProvider,
      model,
      reason: 'offline',
    };
  }

  const primaryProvider: 'groq' | 'gemini' = preferredProvider;
  const secondaryProvider: 'groq' | 'gemini' = primaryProvider === 'groq' ? 'gemini' : 'groq';
  const primary = await getProviderCredentials(primaryProvider);
  const secondary = await getProviderCredentials(secondaryProvider);
  const attempts: OnlineAiAttempt[] = [];

  if (primary.apiKey.trim()) {
    const primaryResult = await requestOnlineAiWithProvider(primaryProvider, primary.model, messages, maxTokens);
    if (primaryResult.ok) {
      return {
        ...primaryResult,
        attemptedProviders: attempts,
      };
    }
    attempts.push({
      provider: primaryResult.provider,
      model: primaryResult.model,
      reason: primaryResult.reason,
      statusCode: primaryResult.statusCode,
    });

    if (secondary.apiKey.trim()) {
      const secondaryResult = await requestOnlineAiWithProvider(secondaryProvider, secondary.model, messages, maxTokens);
      if (secondaryResult.ok) {
        return {
          ...secondaryResult,
          attemptedProviders: attempts,
        };
      }
      return {
        ...secondaryResult,
        attemptedProviders: [
          ...attempts,
          {
            provider: secondaryResult.provider,
            model: secondaryResult.model,
            reason: secondaryResult.reason,
            statusCode: secondaryResult.statusCode,
          },
        ],
      };
    }

    return {
      ...primaryResult,
      attemptedProviders: attempts,
    };
  }

  if (secondary.apiKey.trim()) {
    const secondaryResult = await requestOnlineAiWithProvider(secondaryProvider, secondary.model, messages, maxTokens);
    if (secondaryResult.ok) {
      return {
        ...secondaryResult,
        attemptedProviders: attempts,
      };
    }

    return {
      ...secondaryResult,
      attemptedProviders: [
        ...attempts,
        {
          provider: secondaryResult.provider,
          model: secondaryResult.model,
          reason: secondaryResult.reason,
          statusCode: secondaryResult.statusCode,
        },
      ],
    };
  }

  return {
    ok: false,
    provider: primaryProvider,
    model: primary.model,
    reason: 'missing_api_key',
    attemptedProviders: attempts,
  };
}

async function requestOnlineAiWithProvider(
  provider: 'groq' | 'gemini',
  model: string,
  messages: ChatCompletionMessage[],
  maxTokens: number
): Promise<OnlineAiResult> {
  try {
    const text =
      provider === 'gemini'
        ? await requestGeminiAi(messages, maxTokens)
        : await requestGroqAi(messages, maxTokens);

    return {
      ok: true,
      provider,
      model,
      text,
    };
  } catch (error) {
    return normalizeOnlineAiFailure(provider, model, error);
  }
}
