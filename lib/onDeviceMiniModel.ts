import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { copyAsync, deleteAsync, documentDirectory, getInfoAsync, makeDirectoryAsync } from 'expo-file-system/legacy';
import { Platform } from 'react-native';

const ON_DEVICE_MINI_MODEL_KEY = 'on_device_mini_model_v1';
const ON_DEVICE_MINI_MODEL_DIR = `${documentDirectory}mini-lite`;
const ON_DEVICE_MINI_MODEL_PATH = `${ON_DEVICE_MINI_MODEL_DIR}/model.gguf`;
const STOP_WORDS = ['</s>', '<|end|>', '<|eot_id|>', '<|end_of_text|>', '<|im_end|>', '<|EOT|>', '<|end_of_turn|>'];

export type OnDeviceMiniModelConfig = {
  enabled: boolean;
  backend: 'llama.rn';
  modelUri: string;
  fileName: string;
  size?: number;
  installedAt: string;
  contextSize: number;
  maxTokens: number;
};

export type OnDeviceMiniModelStatus =
  | { ready: true; config: OnDeviceMiniModelConfig; detail: string }
  | { ready: false; reason: 'not_configured' | 'missing_file' | 'native_unavailable' | 'disabled'; detail: string; config?: OnDeviceMiniModelConfig | null };

type GenerateWithOnDeviceMiniInput = {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
};

type GenerateWithOnDeviceMiniResult =
  | { ok: true; text: string; detail: string }
  | { ok: false; reason: 'not_configured' | 'missing_file' | 'native_unavailable' | 'generation_failed'; detail: string };

let cachedContextPromise: Promise<any> | null = null;
let cachedModelUri: string | null = null;

async function ensureModelDirectory() {
  const info = await getInfoAsync(ON_DEVICE_MINI_MODEL_DIR);
  if (!info.exists) {
    await makeDirectoryAsync(ON_DEVICE_MINI_MODEL_DIR, { intermediates: true });
  }
}

function normalizeModelUri(uri: string) {
  return uri.startsWith('file://') ? uri : `file://${uri}`;
}

export async function getOnDeviceMiniModelConfig(): Promise<OnDeviceMiniModelConfig | null> {
  const raw = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as OnDeviceMiniModelConfig;
    if (!parsed?.modelUri || !parsed?.fileName) {
      return null;
    }

    return {
      enabled: parsed.enabled !== false,
      backend: 'llama.rn',
      modelUri: parsed.modelUri,
      fileName: parsed.fileName,
      size: parsed.size,
      installedAt: parsed.installedAt || new Date().toISOString(),
      contextSize: parsed.contextSize || 2048,
      maxTokens: parsed.maxTokens || 160,
    };
  } catch {
    return null;
  }
}

export async function getOnDeviceMiniModelStatus(): Promise<OnDeviceMiniModelStatus> {
  const config = await getOnDeviceMiniModelConfig();
  if (!config) {
    return {
      ready: false,
      reason: 'not_configured',
      detail: 'No local Mini Lite model is installed yet.',
    };
  }

  if (!config.enabled) {
    return {
      ready: false,
      reason: 'disabled',
      detail: 'The local Mini Lite model is installed but turned off.',
      config,
    };
  }

  const info = await getInfoAsync(config.modelUri);
  if (!info.exists) {
    return {
      ready: false,
      reason: 'missing_file',
      detail: 'The saved Mini Lite model file could not be found on this device.',
      config,
    };
  }

  try {
    await import('llama.rn');
  } catch {
    return {
      ready: false,
      reason: 'native_unavailable',
      detail: 'The Mini Lite runtime is installed in code, but it needs a development build to run.',
      config,
    };
  }

  return {
    ready: true,
    config,
    detail: `Mini Lite local model is ready from ${config.fileName}.`,
  };
}

export async function setOnDeviceMiniModelEnabled(enabled: boolean) {
  const config = await getOnDeviceMiniModelConfig();
  if (!config) return null;
  const nextConfig = { ...config, enabled };
  await AsyncStorage.setItem(ON_DEVICE_MINI_MODEL_KEY, JSON.stringify(nextConfig));
  return nextConfig;
}

export async function clearOnDeviceMiniModel() {
  const config = await getOnDeviceMiniModelConfig();
  cachedContextPromise = null;
  cachedModelUri = null;
  await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_KEY);
  if (config?.modelUri) {
    try {
      await deleteAsync(config.modelUri, { idempotent: true });
    } catch {}
  }
}

export async function importOnDeviceMiniModel() {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    multiple: false,
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets?.[0]) {
    return null;
  }

  const asset = result.assets[0];
  const assetName = asset.name || 'model.gguf';
  if (!/\.gguf$/i.test(assetName)) {
    throw new Error('Please choose a GGUF model file.');
  }

  await ensureModelDirectory();
  await copyAsync({
    from: asset.uri,
    to: ON_DEVICE_MINI_MODEL_PATH,
  });

  const fileInfo = await getInfoAsync(ON_DEVICE_MINI_MODEL_PATH);
  const config: OnDeviceMiniModelConfig = {
    enabled: true,
    backend: 'llama.rn',
    modelUri: normalizeModelUri(ON_DEVICE_MINI_MODEL_PATH),
    fileName: assetName,
    size: fileInfo.exists ? fileInfo.size : asset.size,
    installedAt: new Date().toISOString(),
    contextSize: 2048,
    maxTokens: 160,
  };

  cachedContextPromise = null;
  cachedModelUri = null;
  await AsyncStorage.setItem(ON_DEVICE_MINI_MODEL_KEY, JSON.stringify(config));
  return config;
}

async function getOrCreateLlamaContext(config: OnDeviceMiniModelConfig) {
  if (!cachedContextPromise || cachedModelUri !== config.modelUri) {
    cachedModelUri = config.modelUri;
    cachedContextPromise = (async () => {
      const { initLlama } = await import('llama.rn');
      return initLlama({
        model: config.modelUri,
        n_ctx: config.contextSize,
        n_batch: 128,
        n_threads: Platform.OS === 'android' ? 4 : 6,
        n_gpu_layers: Platform.OS === 'ios' ? 99 : 0,
        use_mlock: true,
        use_mmap: true,
      });
    })();
  }

  return cachedContextPromise;
}

export async function generateWithOnDeviceMiniModel(input: GenerateWithOnDeviceMiniInput): Promise<GenerateWithOnDeviceMiniResult> {
  const status = await getOnDeviceMiniModelStatus();
  if (!status.ready) {
    return {
      ok: false,
      reason: status.reason === 'disabled' ? 'not_configured' : status.reason,
      detail: status.detail,
    };
  }

  try {
    const context = await getOrCreateLlamaContext(status.config);
    const result = await context.completion({
      messages: [
        { role: 'system', content: input.systemPrompt },
        { role: 'user', content: input.userPrompt },
      ],
      n_predict: Math.min(input.maxTokens || status.config.maxTokens, status.config.maxTokens),
      temperature: input.temperature ?? 0.25,
      top_p: 0.9,
      top_k: 40,
      stop: STOP_WORDS,
      penalty_repeat: 1.05,
    });

    const text = String(result?.text || '').trim();
    if (!text) {
      return {
        ok: false,
        reason: 'generation_failed',
        detail: 'The local Mini Lite model returned an empty answer.',
      };
    }

    return {
      ok: true,
      text,
      detail: `Generated by Mini Lite on-device via ${status.config.backend}.`,
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'The local Mini Lite model could not finish the request.';
    return {
      ok: false,
      reason: 'generation_failed',
      detail,
    };
  }
}
