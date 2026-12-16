/**
 * GitHub PR の一時状態（保存しない）: 5つの状態と、取った内容（表示中だけ取得・更新。`../shared/source.ts`）.
 * 開発用の表示テストからは `setGithubState(d, 'err')` のように呼ぶ。見本（`githubSource`）と、GitHub から取るとき
 * （`feed.ts` の `pullsSource`、P4c）の両方に当てる.
 */
import { REGISTRY } from '../../app/registry/registry';
import type { Dashboard } from '../../app/store/store';
import { externalSource, type SourceState } from '../shared/source';
import type { Pr } from './github';
import { sampleGithub } from './adapter';
import { SAMPLE_PRS } from './sample';
import { pullsSource } from './feed';

const every = REGISTRY.github?.refresh?.every;
/** Freshness of the PRs fetched from GitHub: the registry `refresh` (P4c). The sample is not fetched again. */
export const GITHUB_REFRESH_MS: number | null = typeof every === 'number' ? every * 1000 : null;
export const GITHUB_KEY = 'prs';

/** 見本（既定）. キーが空のとき（GitHub から取っている間）は何もしない. */
export const githubSource = externalSource<readonly Pr[]>({
  initial: () => SAMPLE_PRS, adapter: () => sampleGithub(), refreshMs: null, empty: v => v.length === 0, skip: k => k === '',
});

export const setGithubState = (d: Dashboard, st: SourceState): void => { githubSource.setState(d, st); pullsSource.setState(d, st); };
export const githubState = (d: Dashboard): SourceState => githubSource.state(d);
export const retryGithub = (d: Dashboard, id: string): void => { githubSource.retry(d, id, GITHUB_KEY, { adapter: sampleGithub(1400) }); };
