/**
 * GPU（WebLLM）の推論をする Web Worker（P4f）. 画面の操作を止めないよう、WebLLM の本体はこの中だけで読み込む（ページ側は
 * `gpu.ts` が文の受け渡しをするだけで、WebLLM を読み込まない）。止める・メモリを空けるのは、ページ側がこの Worker ごと終わらせる。
 *
 * 受け取るもの: `load`（モデルの記録と設定。ダウンロードと読み込み）、`gen`（会話と上限。流れるように文を返す）、`stop`（生成を止める）。
 * 返すもの: `progress`（進み具合と WebLLM の文）、`loaded`、`fail`、`tok`（それまでの全文）、`end`。
 */
import { MLCEngine, type AppConfig, type ChatCompletionMessageParam } from '@mlc-ai/web-llm';

export type GpuIn =
  | Readonly<{ k: 'load'; id: string; appConfig: AppConfig }>
  | Readonly<{ k: 'gen'; n: number; messages: ChatCompletionMessageParam[]; max: number; temp: number }>
  | Readonly<{ k: 'stop' }>;
export type GpuOut =
  | Readonly<{ k: 'progress'; p: number; text: string }>
  | Readonly<{ k: 'loaded' }>
  | Readonly<{ k: 'fail'; x: string }>
  | Readonly<{ k: 'tok'; n: number; text: string }>
  | Readonly<{ k: 'end'; n: number; text: string; err?: string }>;

const scope = self as unknown as { postMessage: (m: GpuOut) => void; onmessage: ((e: MessageEvent<GpuIn>) => void) | null };
const post = (m: GpuOut): void => { scope.postMessage(m); };
const text = (e: unknown): string => (e instanceof Error ? (e.name && e.name !== 'Error' ? e.name + ': ' : '') + e.message : String(e));
let engine: MLCEngine | null = null;

async function load(id: string, appConfig: AppConfig): Promise<void> {
  try {
    engine = new MLCEngine({ appConfig, initProgressCallback: (r) => { post({ k: 'progress', p: r.progress, text: r.text }); } });
    await engine.reload(id);
    post({ k: 'loaded' });
  } catch (e) {
    post({ k: 'fail', x: text(e) });
  }
}

async function gen(n: number, messages: ChatCompletionMessageParam[], max: number, temp: number): Promise<void> {
  let out = '';
  if (!engine) { post({ k: 'end', n, text: '', err: 'モデルが読み込まれていません' }); return; }
  try {
    const chunks = await engine.chat.completions.create({
      messages, stream: true, max_tokens: max, temperature: temp, extra_body: { enable_thinking: false },
    });
    for await (const c of chunks) {
      const piece = c.choices[0]?.delta.content ?? '';
      if (!piece) continue;
      out += piece;
      post({ k: 'tok', n, text: out });
    }
    post({ k: 'end', n, text: out });
  } catch (e) {
    post({ k: 'end', n, text: out, err: text(e) });
  }
}

scope.onmessage = (ev) => {
  const m = ev.data;
  if (m.k === 'load') void load(m.id, m.appConfig);
  else if (m.k === 'gen') void gen(m.n, m.messages, m.max, m.temp);
  else void engine?.interruptGenerate();
};
