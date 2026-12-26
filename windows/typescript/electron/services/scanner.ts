import { constants, type Stats } from 'node:fs';
import { lstat, open, opendir, readdir, realpath } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { ScanEntry, ScanKind, ScanProgress, ScanResult } from '../../src/shared/contracts';

export interface LeftoverApp {
  name: string;
  publisher: string;
}
export interface LeftoverRoots {
  base: string;
  roaming: string;
  local: string;
  localLow: string;
}
export interface ScanOptions {
  tempRoot?: string;
  leftoverRoots?: LeftoverRoots;
  leftoverContext?: () => Promise<{ installed: LeftoverApp[]; previous: LeftoverApp[] }>;
  photoHash?: (file: string) => Promise<string | null>;
  photoRoot?: string;
  photoSimilarity?: number;
}

export interface ScanLimits {
  maxEntries: number;
  maxResults: number;
  maxDepth: number;
  maxDurationMs: number;
  maxHashBytes: number;
  maxFileBytes: number;
}
const DEFAULT_LIMITS: ScanLimits = {
  maxEntries: 40_000,
  maxResults: 4_000,
  maxDepth: 32,
  maxDurationMs: 60_000,
  maxHashBytes: 2 * 1024 ** 3,
  maxFileBytes: 512 * 1024 ** 2,
};
type Candidate = {
  entry: ScanEntry;
  fingerprint: string;
  treeFingerprint?: string;
  contentHash?: string;
};
type PhotoFile = { file: string; stat: Stats; hash: string; contentHash: string };
type Context = {
  controller: AbortController;
  result: ScanResult;
  started: number;
  lastProgress: number;
  progress?: (progress: ScanProgress) => void;
  bytes: number;
  hashBytes: number;
  candidates: Map<string, Candidate>;
};
type TreeSize = { bytes: number; digest: string; safe: boolean };
type Preview = {
  result: ScanResult;
  candidates: Map<string, Candidate>;
  recycleSelection?: Set<string>;
};
export const TEMP_RETENTION_DAYS = 7;
class StopScan extends Error {
  constructor() {
    super('The scan or file validation was stopped');
  }
}

export class ScanService {
  private active: Context | undefined;
  private readonly validations = new Set<AbortController>();
  private latest: Preview | undefined;
  private readonly limits: ScanLimits;
  private readonly tempRoot: string;
  private readonly leftoverRoots: LeftoverRoots;
  private readonly leftoverContext?: ScanOptions['leftoverContext'];
  private readonly photoHash?: ScanOptions['photoHash'];
  private readonly photoRoot: string;
  private readonly photoSimilarity: number;
  constructor(limits: Partial<ScanLimits> = {}, options: ScanOptions = {}) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    // This override is main-process configuration for tests, never a renderer argument.
    this.tempRoot = options.tempRoot ?? defaultTempRoot();
    this.leftoverRoots = options.leftoverRoots ?? defaultLeftoverRoots();
    this.leftoverContext = options.leftoverContext;
    this.photoHash = options.photoHash;
    this.photoRoot = options.photoRoot ?? path.join(os.homedir(), 'Pictures');
    this.photoSimilarity = options.photoSimilarity ?? 8;
  }

  cancel(): void {
    this.active?.controller.abort();
    for (const controller of this.validations) controller.abort();
  }
  getResult(scanId: string): ScanResult | undefined {
    return this.latest?.result.id === scanId ? structuredClone(this.latest.result) : undefined;
  }
  async scan(
    kind: ScanKind,
    root?: string,
    progress?: (progress: ScanProgress) => void,
  ): Promise<ScanResult> {
    if (
      !['clean', 'purge', 'installers', 'analyze', 'duplicates', 'leftovers', 'photos'].includes(kind)
    )
      throw new Error('Unknown scan kind');
    this.cancel();
    this.latest = undefined;
    if (kind === 'clean' && root !== undefined)
      throw new Error(
        'Temporary cleanup uses the fixed user temp folder; a custom root is not allowed',
      );
    if (kind === 'leftovers' && root !== undefined)
      throw new Error('Leftover discovery uses the fixed application-data folders');
    const chosenRoot =
      kind === 'clean'
        ? this.tempRoot
        : kind === 'leftovers'
          ? this.leftoverRoots.base
          : kind === 'photos'
            ? root || this.photoRoot
            : root || defaultRoot(kind);
    const ctx: Context = {
      controller: new AbortController(),
      started: Date.now(),
      lastProgress: 0,
      progress,
      bytes: 0,
      hashBytes: 0,
      candidates: new Map(),
      result: {
        id: randomUUID(),
        kind,
        root: chosenRoot,
        entries: [],
        totalBytes: 0,
        scanned: 0,
        skipped: 0,
        truncated: false,
        cancelled: false,
        timestamp: Date.now(),
      },
    };
    this.active = ctx;
    try {
      const checkedRoot =
        kind === 'leftovers'
          ? await this.validateLeftoverRoot(chosenRoot)
          : await validateRoot(
              chosenRoot,
              kind !== 'analyze',
              kind === 'clean' ? this.tempRoot : undefined,
            );
      ctx.result.root = checkedRoot;
      this.emit(ctx, checkedRoot, true);
      if (kind === 'clean') await this.clean(ctx, checkedRoot);
      else if (kind === 'analyze') await this.analyze(ctx, checkedRoot);
      else if (kind === 'purge') await this.purge(ctx, checkedRoot, 0);
      else if (kind === 'installers') await this.installers(ctx, checkedRoot);
      else if (kind === 'leftovers') await this.leftovers(ctx, checkedRoot);
      else if (kind === 'photos') await this.photos(ctx, checkedRoot);
      else await this.duplicates(ctx, checkedRoot);
    } catch (error) {
      if (!(error instanceof StopScan)) throw error;
    } finally {
      ctx.result.cancelled = ctx.controller.signal.aborted;
      ctx.result.entries.sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path));
      ctx.result.totalBytes = ctx.result.entries.reduce((sum, item) => sum + item.bytes, 0);
      if (this.active === ctx) {
        this.active = undefined;
        if (!ctx.result.cancelled)
          this.latest = { result: structuredClone(ctx.result), candidates: ctx.candidates };
      }
      this.emit(ctx, ctx.result.root, true);
    }
    return structuredClone(ctx.result);
  }

  /** Validates server-owned IDs, never renderer-supplied file paths. Does not delete anything. */
  async validateRecycle(scanId: string, ids: string[]): Promise<ScanEntry[]> {
    const latest = this.requireLatest(scanId);
    latest.recycleSelection = undefined;
    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > 200 ||
      ids.some((id) => typeof id !== 'string')
    )
      throw new Error('Select between 1 and 200 scanned items');
    if (new Set(ids).size !== ids.length)
      throw new Error('Duplicate selection IDs are not allowed');
    const selection = new Set(ids);
    const selected: ScanEntry[] = [];
    const ctx = this.validationContext(latest);
    try {
      const checkedGroups = new Set<string>();
      for (const id of ids) {
        const candidate = latest.candidates.get(id);
        if (!candidate)
          throw new Error('This item was not authorized by the latest complete preview');
        selected.push(await this.revalidateCandidate(latest, candidate, ctx));
        if (candidate.entry.group && !checkedGroups.has(candidate.entry.group)) {
          await this.validateKeeper(latest, candidate.entry.group, selection, ctx);
          checkedGroups.add(candidate.entry.group);
        }
      }
      this.check(ctx);
      this.requireLatest(scanId);
      latest.recycleSelection = selection;
      return selected;
    } finally {
      this.validations.delete(ctx.controller);
    }
  }

  /** Call immediately before each native recycle-bin operation, after confirmation. */
  async revalidateEntry(scanId: string, id: string): Promise<ScanEntry> {
    const latest = this.requireLatest(scanId);
    const candidate = latest.candidates.get(id);
    if (!candidate) throw new Error('This item is not in the latest authorized preview');
    const ctx = this.validationContext(latest);
    try {
      const entry = await this.revalidateCandidate(latest, candidate, ctx);
      if (entry.group) {
        if (!latest.recycleSelection?.has(id))
          throw new Error('Review and validate the entire duplicate selection before recycling');
        await this.validateKeeper(latest, entry.group, latest.recycleSelection, ctx);
        // Keeper hashing can take time; catch a selected-path change during that work.
        await this.checkCandidatePath(latest, candidate);
      }
      this.check(ctx);
      this.requireLatest(scanId);
      return entry;
    } finally {
      this.validations.delete(ctx.controller);
    }
  }

  private async revalidateCandidate(
    latest: Preview,
    candidate: Candidate,
    ctx: Context,
  ): Promise<ScanEntry> {
    const { entry } = candidate;
    const stat = await this.checkCandidatePath(latest, candidate);
    const tempRoot = latest.result.kind === 'clean' ? this.tempRoot : undefined;
    const cutoff = tempRoot ? Date.now() - TEMP_RETENTION_DAYS * 86_400_000 : undefined;
    if (cutoff !== undefined && stat.mtimeMs >= cutoff)
      throw new Error('The temporary item is too recent to recycle. Scan again.');
    if (candidate.treeFingerprint) {
      let measured: TreeSize;
      try {
        measured = await this.measure(ctx, entry.path, 0, cutoff);
      } catch {
        throw new Error('The directory could not be fully revalidated. Scan again.');
      }
      if (!measured.safe || measured.digest !== candidate.treeFingerprint)
        throw new Error('The directory contents changed after preview. Scan again.');
    }
    if (candidate.contentHash) {
      if (!stat.isFile() || ctx.hashBytes + stat.size > this.limits.maxHashBytes)
        throw new Error('Selected content revalidation exceeded its safety limit. Select fewer items.');
      const digest = await this.hashFile(ctx, entry.path, stat);
      if (digest !== candidate.contentHash)
        throw new Error('File contents changed after preview. Scan again.');
    }
    return { ...entry };
  }

  private async checkCandidatePath(latest: Preview, candidate: Candidate): Promise<Stats> {
    const { entry } = candidate;
    const kind = latest.result.kind;
    const root =
      kind === 'leftovers'
        ? await this.validateLeftoverRoot(latest.result.root)
        : await validateRoot(latest.result.root, true, kind === 'clean' ? this.tempRoot : undefined);
    if (!isInside(entry.path, root))
      throw new Error('The selected item is outside the preview folder');
    await assertNoSymlinkAncestors(entry.path);
    if (kind === 'leftovers') {
      if (!this.allowedLeftoverRoots(root).some((allowed) => isInside(entry.path, allowed)))
        throw new Error('Only application-data folders inside the scanned folders can be recycled');
    } else {
      assertUnprotected(entry.path, kind === 'clean' ? this.tempRoot : undefined);
    }
    const stat = await lstat(entry.path);
    if (stat.isSymbolicLink() || fingerprint(stat) !== candidate.fingerprint)
      throw new Error('The selected item changed after preview. Scan again.');
    return stat;
  }

  private async validateKeeper(
    latest: Preview,
    group: string,
    selection: Set<string>,
    ctx: Context,
  ): Promise<void> {
    // Only server-owned, unrecycled, unselected candidates can preserve a copy.
    const keepers = [...latest.candidates.values()].filter(
      ({ entry }) => entry.group === group && !selection.has(entry.id),
    );
    if (!keepers.length)
      throw new Error('Keep at least one unselected copy of every duplicate group');
    for (const keeper of keepers) {
      try {
        await this.revalidateCandidate(latest, keeper, ctx);
        return;
      } catch (error) {
        if (error instanceof StopScan) throw error;
        // A changed/missing keeper is never trusted; another verified copy may still remain.
        this.check(ctx);
      }
    }
    throw new Error('No unchanged duplicate copy remains outside the selection. Scan again.');
  }

  private validationContext(latest: Preview): Context {
    const controller = new AbortController();
    this.validations.add(controller);
    return {
      controller,
      started: Date.now(),
      lastProgress: 0,
      bytes: 0,
      hashBytes: 0,
      candidates: new Map(),
      result: { ...latest.result, entries: [], scanned: 0, skipped: 0, truncated: false },
    };
  }

  /** Remove a successfully recycled item from the allowlist to prevent replay. */
  markRecycled(scanId: string, id: string): void {
    if (this.latest?.result.id === scanId) this.latest.candidates.delete(id);
  }

  private requireLatest(scanId: string) {
    if (!this.latest || this.latest.result.id !== scanId)
      throw new Error('Preview expired. Scan again before recycling.');
    if (this.latest.result.kind === 'analyze')
      throw new Error('Storage analysis is read-only. Choose a cleanup tool to recycle items.');
    if (this.latest.result.cancelled)
      throw new Error('Cancelled previews cannot authorize recycling');
    if (Date.now() - this.latest.result.timestamp > 15 * 60_000)
      throw new Error('Preview expired. Scan again before recycling.');
    return this.latest;
  }
  private check(ctx: Context, file = ctx.result.root): void {
    if (ctx.controller.signal.aborted) throw new StopScan();
    if (
      ctx.result.scanned >= this.limits.maxEntries ||
      Date.now() - ctx.started >= this.limits.maxDurationMs ||
      ctx.result.entries.length >= this.limits.maxResults
    ) {
      ctx.result.truncated = true;
      throw new StopScan();
    }
    this.emit(ctx, file);
  }
  private emit(ctx: Context, file: string, force = false): void {
    if (ctx.progress && (force || Date.now() - ctx.lastProgress > 150)) {
      ctx.lastProgress = Date.now();
      ctx.progress({ scanned: ctx.result.scanned, bytes: ctx.bytes, path: file });
    }
  }
  private async *children(
    ctx: Context,
    directory: string,
  ): AsyncGenerator<{ file: string; stat: Stats }> {
    this.check(ctx, directory);
    let handle;
    try {
      await assertNoSymlinkAncestors(directory);
      handle = await opendir(directory);
    } catch {
      ctx.result.skipped++;
      return;
    }
    for await (const item of handle) {
      this.check(ctx, directory);
      const file = path.join(directory, item.name);
      ctx.result.scanned++;
      try {
        const stat = await lstat(file);
        yield { file, stat };
      } catch (error) {
        if (error instanceof StopScan) throw error;
        ctx.result.skipped++;
      }
    }
  }
  private async measure(
    ctx: Context,
    directory: string,
    depth: number,
    olderThan?: number,
  ): Promise<TreeSize> {
    this.check(ctx, directory);
    if (depth > this.limits.maxDepth) {
      ctx.result.truncated = true;
      return { bytes: 0, digest: '', safe: false };
    }
    const before = await lstat(directory);
    if (
      !before.isDirectory() ||
      before.isSymbolicLink() ||
      (olderThan !== undefined && before.mtimeMs >= olderThan)
    )
      return { bytes: 0, digest: '', safe: false };
    let bytes = 0;
    let safe = true;
    const children: string[] = [];
    const skippedBefore = ctx.result.skipped;
    for await (const { file, stat } of this.children(ctx, directory)) {
      if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) {
        ctx.result.skipped++;
        safe = false;
        continue;
      }
      if (olderThan !== undefined && stat.mtimeMs >= olderThan) safe = false;
      if (stat.isDirectory()) {
        const child = await this.measure(ctx, file, depth + 1, olderThan);
        bytes += child.bytes;
        safe &&= child.safe;
        children.push(`${path.basename(file)}\0${fingerprint(stat)}\0${child.digest}`);
      } else {
        bytes += stat.size;
        ctx.bytes += stat.size;
        children.push(`${path.basename(file)}\0${fingerprint(stat)}`);
      }
    }
    const after = await lstat(directory);
    safe &&= skippedBefore === ctx.result.skipped && fingerprint(before) === fingerprint(after);
    const digest = createHash('sha256')
      .update(fingerprint(before))
      .update(children.sort().join('\n'))
      .digest('hex');
    return { bytes, digest, safe };
  }
  private add(
    ctx: Context,
    file: string,
    stat: Stats,
    bytes: number,
    category: string,
    treeFingerprint?: string,
    group?: string,
    contentHash?: string,
  ): void {
    this.check(ctx, file);
    const entry: ScanEntry = {
      id: randomUUID(),
      name: path.basename(file),
      path: file,
      bytes,
      category,
      modified: stat.mtimeMs,
      isDirectory: stat.isDirectory(),
      ...(group ? { group } : {}),
    };
    ctx.result.entries.push(entry);
    ctx.candidates.set(entry.id, {
      entry: { ...entry },
      fingerprint: fingerprint(stat),
      treeFingerprint,
      contentHash,
    });
  }
  private async clean(ctx: Context, root: string): Promise<void> {
    const cutoff = Date.now() - TEMP_RETENTION_DAYS * 86_400_000;
    for await (const { file, stat } of this.children(ctx, root)) {
      if (
        stat.isSymbolicLink() ||
        (!stat.isFile() && !stat.isDirectory()) ||
        stat.mtimeMs >= cutoff
      ) {
        ctx.result.skipped++;
        continue;
      }
      assertUnprotected(file, root);
      const category = `Temporary files · older than ${TEMP_RETENTION_DAYS} days`;
      if (stat.isDirectory()) {
        const measured = await this.measure(ctx, file, 0, cutoff);
        if (measured.safe) this.add(ctx, file, stat, measured.bytes, category, measured.digest);
        else ctx.result.skipped++;
      } else {
        ctx.bytes += stat.size;
        this.add(ctx, file, stat, stat.size, category);
      }
    }
  }
  private async analyze(ctx: Context, root: string): Promise<void> {
    for await (const { file, stat } of this.children(ctx, root)) {
      if (stat.isSymbolicLink()) {
        ctx.result.skipped++;
        continue;
      }
      if (stat.isDirectory()) {
        const size = await this.measure(ctx, file, 0);
        this.add(ctx, file, stat, size.bytes, 'Folder');
      } else if (stat.isFile()) {
        ctx.bytes += stat.size;
        this.add(ctx, file, stat, stat.size, 'File');
      }
    }
  }
  private async purge(ctx: Context, directory: string, depth: number): Promise<void> {
    if (depth > Math.min(this.limits.maxDepth, 8)) {
      ctx.result.truncated = true;
      return;
    }
    let protectedPath = false;
    try {
      assertUnprotected(directory);
    } catch {
      protectedPath = true;
    }
    if (protectedPath) {
      ctx.result.skipped++;
      return;
    }
    const entries: { file: string; stat: Stats }[] = [];
    for await (const item of this.children(ctx, directory)) entries.push(item);
    const names = new Set(
      entries
        .filter((item) => item.stat.isFile() && !item.stat.isSymbolicLink())
        .map((item) => path.basename(item.file).toLowerCase()),
    );
    for (const { file, stat } of entries) {
      this.check(ctx, file);
      if (stat.isSymbolicLink()) {
        ctx.result.skipped++;
        continue;
      }
      if (!stat.isDirectory()) continue;
      const name = path.basename(file).toLowerCase();
      if (name === '.git' || name === '.ssh' || name === '.gnupg') continue;
      const category = artifactCategory(name, names);
      if (category) {
        const size = await this.measure(ctx, file, 0);
        if (size.safe && size.bytes > 0)
          this.add(ctx, file, stat, size.bytes, category, size.digest);
        else ctx.result.skipped++;
      } else if (
        !['node_modules', 'vendor', '.venv', 'venv', 'target', 'bin', 'obj'].includes(name)
      ) {
        await this.purge(ctx, file, depth + 1);
      }
    }
  }
  private async installers(ctx: Context, root: string): Promise<void> {
    const cutoff = Date.now() - 30 * 86_400_000;
    for await (const { file, stat } of this.children(ctx, root)) {
      if (stat.isSymbolicLink()) {
        ctx.result.skipped++;
        continue;
      }
      if (
        stat.isFile() &&
        stat.mtimeMs < cutoff &&
        /\.(exe|msi|msix|msixbundle|iso|zip|7z|rar|tar\.gz)$/i.test(file)
      ) {
        ctx.bytes += stat.size;
        this.add(ctx, file, stat, stat.size, 'Installer / archive · older than 30 days');
      }
    }
  }
  private async duplicates(ctx: Context, root: string): Promise<void> {
    const bySize = new Map<number, { file: string; stat: Stats }[]>();
    const physicalFiles = new Set<string>();
    const walk = async (directory: string, depth: number): Promise<void> => {
      if (depth > this.limits.maxDepth) {
        ctx.result.truncated = true;
        return;
      }
      for await (const item of this.children(ctx, directory)) {
        if (item.stat.isSymbolicLink()) {
          ctx.result.skipped++;
          continue;
        }
        if (item.stat.isDirectory()) {
          if (path.basename(item.file).toLowerCase() !== '.git') await walk(item.file, depth + 1);
        } else if (item.stat.isFile() && item.stat.size > 0) {
          if (item.stat.size > this.limits.maxFileBytes) {
            ctx.result.skipped++;
            ctx.result.truncated = true;
            continue;
          }
          // Multiple hard links share the same storage; do not report them as extra copies.
          if (item.stat.ino && item.stat.nlink > 1) {
            const physicalId = `${item.stat.dev}:${item.stat.ino}`;
            if (physicalFiles.has(physicalId)) {
              ctx.result.skipped++;
              continue;
            }
            physicalFiles.add(physicalId);
          }
          const group = bySize.get(item.stat.size) ?? [];
          group.push(item);
          bySize.set(item.stat.size, group);
          ctx.bytes += item.stat.size;
        }
      }
    };
    await walk(root, 0);
    for (const group of bySize.values()) {
      if (group.length < 2) continue;
      const hashes = new Map<string, typeof group>();
      let hashBudgetReached = false;
      for (const item of group) {
        this.check(ctx, item.file);
        if (ctx.hashBytes + item.stat.size > this.limits.maxHashBytes) {
          ctx.result.truncated = true;
          hashBudgetReached = true;
          break;
        }
        let digest;
        try {
          digest = await this.hashFile(ctx, item.file, item.stat);
        } catch (error) {
          if (error instanceof StopScan) throw error;
          ctx.result.skipped++;
          continue;
        }
        const matches = hashes.get(digest) ?? [];
        matches.push(item);
        hashes.set(digest, matches);
      }
      for (const [digest, items] of hashes) {
        if (items.length < 2) continue;
        for (const { file, stat } of items)
          this.add(ctx, file, stat, stat.size, 'SHA-256 match', undefined, digest, digest);
      }
      // Preserve already-confirmed pairs even when the next file exceeds the byte budget.
      if (hashBudgetReached) return;
    }
  }
  private async validateLeftoverRoot(root: string): Promise<string> {
    const checked = await validateRoot(root, false);
    const expected = await realpath(path.resolve(this.leftoverRoots.base));
    if (checked !== expected)
      throw new Error('Leftover discovery uses the fixed application-data folders');
    for (const allowed of [this.leftoverRoots.roaming, this.leftoverRoots.local, this.leftoverRoots.localLow]) {
      if (!isInsideOrEqual(path.resolve(allowed), checked))
        throw new Error('Leftover folders must stay inside the scanned application-data base');
    }
    return checked;
  }

  private allowedLeftoverRoots(canonicalBase: string): string[] {
    const base = path.resolve(this.leftoverRoots.base);
    return [this.leftoverRoots.roaming, this.leftoverRoots.local, this.leftoverRoots.localLow].map(
      (allowed) => {
        const relative = path.relative(base, path.resolve(allowed));
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative))
          throw new Error('Leftover folders must stay inside the scanned application-data base');
        return path.join(canonicalBase, relative);
      },
    );
  }

  /**
   * Finds app-data folders (direct children of Roaming, Local and LocalLow) that belong to no
   * installed app and carry evidence of being an application profile: either a previously seen
   * app that is no longer installed, or stale (>30 days) folders with app-profile contents.
   */
  private async leftovers(ctx: Context, root: string): Promise<void> {
    const context = this.leftoverContext
      ? await this.leftoverContext()
      : { installed: [], previous: [] };
    if (ctx.controller.signal.aborted) throw new StopScan();
    const installedTokens = new Set<string>();
    const installedExact = new Set<string>();
    const installedNames: string[] = [];
    for (const app of context.installed) {
      for (const token of tokens(`${app.name} ${app.publisher}`))
        if (token.length >= 3 && !GENERIC_APP_TOKENS.has(token)) installedTokens.add(token);
      const normalized = normalizeName(app.name);
      if (normalized) installedExact.add(normalized);
      if (normalized.length >= 4) installedNames.push(normalized);
      const publisher = normalizeName(app.publisher);
      if (publisher) installedExact.add(publisher);
      if (publisher.length >= 4) installedNames.push(publisher);
    }
    const previous = context.previous.map((app) => ({
      distinctive: [...tokens(`${app.name} ${app.publisher}`)].filter(isDistinctiveToken),
      exact: [normalizeName(app.name), normalizeName(app.publisher)].filter(Boolean),
    }));
    const now = Date.now();
    const previousCutoff = now - LEFTOVER_PREVIOUS_DAYS * 86_400_000;
    const staleCutoff = now - LEFTOVER_STALE_DAYS * 86_400_000;
    const roots: { dir: string; excluded: Set<string> }[] = [
      { dir: path.join(root, path.relative(path.resolve(this.leftoverRoots.base), path.resolve(this.leftoverRoots.roaming))), excluded: ROAMING_EXCLUDED },
      { dir: path.join(root, path.relative(path.resolve(this.leftoverRoots.base), path.resolve(this.leftoverRoots.local))), excluded: LOCAL_EXCLUDED },
      { dir: path.join(root, path.relative(path.resolve(this.leftoverRoots.base), path.resolve(this.leftoverRoots.localLow))), excluded: LOCAL_LOW_EXCLUDED },
    ];

    for (const { dir, excluded } of roots) {
      let handle;
      try {
        await assertNoSymlinkAncestors(dir);
        handle = await opendir(dir);
      } catch {
        ctx.result.skipped++;
        continue;
      }
      for await (const item of handle) {
        this.check(ctx, dir);
        const file = path.join(dir, item.name);
        ctx.result.scanned++;
        const lower = item.name.toLowerCase();
        if (excluded.has(lower)) continue;
        const normalized = normalizeName(item.name);
        if (!normalized) continue;
        const nameTokens = tokens(item.name);
        // Belongs to an app that is still installed: never offer it. Folder names often run
        // words together (BaiduYunKernel, AMDSoftwareInstaller), so compare joined names too.
        if (
          installedExact.has(normalized) ||
          nameTokens.some((token) => token.length >= 3 && installedTokens.has(token)) ||
          installedNames.some(
            (name) =>
              normalized.includes(name) || (normalized.length >= 4 && name.includes(normalized)),
          )
        )
          continue;
        let stat: Stats;
        try {
          stat = await lstat(file);
        } catch {
          ctx.result.skipped++;
          continue;
        }
        if (stat.isSymbolicLink() || !stat.isDirectory()) {
          ctx.result.skipped++;
          continue;
        }
        const distinctive = nameTokens.filter(isDistinctiveToken);
        const matchesPrevious = previous.some(
          (app) => app.exact.includes(normalized) || app.distinctive.some((token) => distinctive.includes(token)),
        );
        let category: string;
        if (matchesPrevious) {
          if (stat.mtimeMs >= previousCutoff) continue;
          category = `Leftover data · previously installed app`;
        } else {
          if (stat.mtimeMs >= staleCutoff) continue;
          if (!(await looksLikeAppProfile(file))) continue;
          category = `Leftover data · stale app data`;
        }
        let measured: TreeSize;
        try {
          measured = await this.measure(ctx, file, 0);
        } catch (error) {
          if (error instanceof StopScan) throw error;
          ctx.result.skipped++;
          continue;
        }
        if (!measured.safe) {
          ctx.result.skipped++;
          continue;
        }
        ctx.bytes += measured.bytes;
        this.add(ctx, file, stat, measured.bytes, category, measured.digest);
      }
    }
  }

  /**
   * Groups images by perceptual dHash (Hamming distance <= photoSimilarity). Every grouped file
   * also records its SHA-256 so recycling can re-verify the exact bytes it will move; at least one
   * unselected similar photo per group must remain, mirroring the duplicate-copy rule.
   */
  private async photos(ctx: Context, root: string): Promise<void> {
    if (!this.photoHash) throw new Error('Photo similarity is unavailable in this environment');
    const { photoHash } = this;
    const files: PhotoFile[] = [];
    const physicalFiles = new Set<string>();
    let budgetReached = false;
    const walk = async (directory: string, depth: number): Promise<void> => {
      if (budgetReached) return;
      if (depth > this.limits.maxDepth) {
        ctx.result.truncated = true;
        return;
      }
      for await (const item of this.children(ctx, directory)) {
        if (budgetReached) return;
        if (item.stat.isSymbolicLink()) {
          ctx.result.skipped++;
          continue;
        }
        if (item.stat.isDirectory()) {
          await walk(item.file, depth + 1);
          continue;
        }
        if (!item.stat.isFile()) continue;
        const extension = path.extname(item.file).toLowerCase();
        if (
          !PHOTO_EXTENSIONS.has(extension) ||
          item.stat.size <= 0 ||
          item.stat.size > MAX_PHOTO_BYTES
        ) {
          ctx.result.skipped++;
          continue;
        }
        if (item.stat.nlink > 1) {
          const physicalId = `${item.stat.dev}:${item.stat.ino}`;
          if (physicalFiles.has(physicalId)) {
            ctx.result.skipped++;
            continue;
          }
          physicalFiles.add(physicalId);
        }
        this.check(ctx, item.file);
        if (ctx.hashBytes + item.stat.size > this.limits.maxHashBytes) {
          ctx.result.truncated = true;
          budgetReached = true;
          return;
        }
        let hash: string | null;
        try {
          hash = await photoHash(item.file);
        } catch (error) {
          if (error instanceof StopScan) throw error;
          hash = null;
        }
        if (!hash || !/^[0-9a-f]{16}$/i.test(hash)) {
          ctx.result.skipped++;
          continue;
        }
        let contentHash: string;
        try {
          contentHash = await this.hashFile(ctx, item.file, item.stat);
        } catch (error) {
          if (error instanceof StopScan) throw error;
          ctx.result.skipped++;
          continue;
        }
        files.push({ file: item.file, stat: item.stat, hash: hash.toLowerCase(), contentHash });
      }
    };
    await walk(root, 0);

    const parent = files.map((_, index) => index);
    const find = (index: number): number => {
      let current = index;
      while (parent[current] !== current) {
        parent[current] = parent[parent[current]];
        current = parent[current];
      }
      return current;
    };
    const union = (a: number, b: number) => {
      const rootA = find(a);
      const rootB = find(b);
      if (rootA !== rootB) parent[rootA] = rootB;
    };
    // Locality-sensitive bands over the four 16-bit quarters keep candidate pairs small.
    const buckets = new Map<string, number[]>();
    files.forEach((item, index) => {
      for (let band = 0; band < 4; band++) {
        const key = `${band}:${item.hash.slice(band * 4, band * 4 + 4)}`;
        const list = buckets.get(key);
        if (list) list.push(index);
        else buckets.set(key, [index]);
      }
    });
    for (const list of buckets.values()) {
      if (list.length < 2) continue;
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++)
          if (
            find(list[i]) !== find(list[j]) &&
            hammingHex(files[list[i]].hash, files[list[j]].hash) <= this.photoSimilarity
          )
            union(list[i], list[j]);
    }
    const groups = new Map<number, number[]>();
    files.forEach((_, index) => {
      const key = find(index);
      const members = groups.get(key);
      if (members) members.push(index);
      else groups.set(key, [index]);
    });
    for (const members of groups.values()) {
      if (members.length < 2) continue;
      const groupId = `sim-${randomUUID()}`;
      for (const index of members) {
        const item = files[index];
        ctx.bytes += item.stat.size;
        this.add(
          ctx,
          item.file,
          item.stat,
          item.stat.size,
          'Similar photos',
          undefined,
          groupId,
          item.contentHash,
        );
      }
    }
  }

  private async hashFile(ctx: Context, file: string, original: Stats): Promise<string> {
    await assertNoSymlinkAncestors(file);
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      if (fingerprint(await handle.stat()) !== fingerprint(original))
        throw new Error('File changed before hashing');
      const hash = createHash('sha256');
      const buffer = Buffer.allocUnsafe(1024 * 1024);
      let position = 0;
      while (position < original.size) {
        this.check(ctx, file);
        const { bytesRead } = await handle.read(
          buffer,
          0,
          Math.min(buffer.length, original.size - position),
          position,
        );
        if (!bytesRead) throw new Error('File changed while hashing');
        hash.update(buffer.subarray(0, bytesRead));
        position += bytesRead;
        ctx.hashBytes += bytesRead;
      }
      if (
        fingerprint(await handle.stat()) !== fingerprint(original) ||
        fingerprint(await lstat(file)) !== fingerprint(original)
      )
        throw new Error('File changed while hashing');
      return hash.digest('hex');
    } finally {
      await handle.close();
    }
  }
}

const LEFTOVER_PREVIOUS_DAYS = 7;
const LEFTOVER_STALE_DAYS = 30;
const MAX_PHOTO_BYTES = 32 * 1024 ** 2;
const PHOTO_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.bmp',
  '.gif',
  '.tif',
  '.tiff',
]);
const GENERIC_APP_TOKENS = new Set([
  'app',
  'apps',
  'application',
  'client',
  'company',
  'corporation',
  'desktop',
  'digital',
  'driver',
  'drivers',
  'entertainment',
  'free',
  'game',
  'games',
  'global',
  'group',
  'inc',
  'interactive',
  'international',
  'labs',
  'limited',
  'llc',
  'ltd',
  'media',
  'network',
  'networks',
  'official',
  'pack',
  'plus',
  'pro',
  'product',
  'products',
  'runtime',
  'services',
  'solutions',
  'studio',
  'studios',
  'suite',
  'system',
  'systems',
  'technologies',
  'technology',
  'the',
  'tools',
  'update',
  'utilities',
  'utility',
  'version',
  'windows',
  'x64',
  'x86',
]);
// Folders that are operating-system or developer-tooling storage, never app leftovers.
const COMMON_EXCLUDED = [
  'assemblies',
  'connecteddevicesplatform',
  'crashdumps',
  'd3dscache',
  'downloads',
  'elevateddiagnostics',
  'go-build',
  'gradle',
  'grouppolicy',
  'history',
  'iconcache',
  'maven',
  'microsoft',
  'netcache',
  'node-gyp',
  'npm',
  'npm-cache',
  'nuget',
  'packages',
  'peerdistrepub',
  'pip',
  'placeholdertilelogofolder',
  'pnpm',
  'pnpm-cache',
  'pnpm-store',
  'programs',
  'publish',
  'speech',
  'temp',
  'tmp',
  'virtualstore',
  'windows',
  'wsl',
  'yarn',
];
const ROAMING_EXCLUDED = new Set([...COMMON_EXCLUDED, 'installshield', 'packages']);
const LOCAL_EXCLUDED = new Set([
  ...COMMON_EXCLUDED,
  'application data',
  'apps',
  'comms',
  'fontconfig',
  'packagesystem',
  'programdata',
  'temp',
  'uv',
  'windowsoobeapphost',
]);
const LOCAL_LOW_EXCLUDED = new Set([...COMMON_EXCLUDED, 'low']);
const PROFILE_SIGNATURES = new Set([
  'blob_storage',
  'cache',
  'cache_data',
  'cachestorage',
  'cacheddata',
  'code cache',
  'cookies',
  'crashpad',
  'crash reports',
  'data',
  'databases',
  'gpucache',
  'indexeddb',
  'local state',
  'local storage',
  'log',
  'logs',
  'preferences',
  'service worker',
  'session storage',
  'shadercache',
  'user data',
]);
function defaultLeftoverRoots(): LeftoverRoots {
  const base = path.join(os.homedir(), 'AppData');
  return {
    base,
    roaming: path.join(base, 'Roaming'),
    local: path.join(base, 'Local'),
    localLow: path.join(base, 'LocalLow'),
  };
}
function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}
function tokens(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}
function isDistinctiveToken(token: string): boolean {
  return token.length >= 4 && !GENERIC_APP_TOKENS.has(token);
}
/** Bounded look at the top two folder levels for app-profile markers (caches, prefs, logs). */
async function looksLikeAppProfile(directory: string): Promise<boolean> {
  let pending: { dir: string; depth: number }[] = [{ dir: directory, depth: 0 }];
  let inspected = 0;
  while (pending.length && inspected < 600) {
    const current = pending.shift()!;
    let entries;
    try {
      entries = await readdir(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (++inspected > 600) return false;
      const lower = entry.name.toLowerCase();
      if (
        PROFILE_SIGNATURES.has(lower) ||
        lower.endsWith('.log') ||
        lower.endsWith('.ldb') ||
        lower.endsWith('.sqlite')
      )
        return true;
      if (entry.isDirectory() && current.depth < 1) {
        pending.push({ dir: path.join(current.dir, entry.name), depth: current.depth + 1 });
      }
    }
  }
  return false;
}
function hammingHex(a: string, b: string): number {
  let value = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let bits = 0;
  while (value > 0n) {
    value &= value - 1n;
    bits++;
  }
  return bits;
}
function isInsideOrEqual(file: string, root: string): boolean {
  const relative = path.relative(root, file);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}
function defaultRoot(kind: ScanKind): string {
  if (kind === 'photos') return path.join(os.homedir(), 'Pictures');
  return path.join(os.homedir(), kind === 'installers' ? 'Downloads' : 'Documents');
}
function defaultTempRoot(): string {
  if (process.platform === 'win32') return path.join(os.homedir(), 'AppData', 'Local', 'Temp');
  const root = os.tmpdir();
  // macOS exposes its OS-owned temp location through the standard /var alias.
  // Normalize only that known alias; all remaining ancestors must pass lstat checks.
  return process.platform === 'darwin' && root.startsWith('/var/') ? `/private${root}` : root;
}
function artifactCategory(name: string, markers: Set<string>): string | undefined {
  if (
    markers.has('package.json') &&
    ['node_modules', '.next', '.nuxt', '.turbo', '.parcel-cache'].includes(name)
  )
    return 'JavaScript dependencies / cache';
  if (markers.has('cargo.toml') && name === 'target') return 'Rust build output';
  if (
    (markers.has('pom.xml') || markers.has('build.gradle')) &&
    ['target', '.gradle'].includes(name)
  )
    return 'Java build output';
  if (
    [...markers].some((marker) => /\.(csproj|fsproj|vbproj)$/.test(marker)) &&
    ['bin', 'obj'].includes(name)
  )
    return '.NET build output';
  if (
    ['requirements.txt', 'pyproject.toml', 'setup.py'].some((marker) => markers.has(marker)) &&
    ['.venv', '__pycache__', '.pytest_cache', '.mypy_cache'].includes(name)
  )
    return 'Python environment / cache';
  return undefined;
}
function fingerprint(stat: Stats): string {
  return [
    stat.dev,
    stat.ino,
    stat.mode,
    stat.size,
    stat.mtimeMs,
    stat.ctimeMs,
    stat.birthtimeMs,
  ].join(':');
}
function isInside(file: string, root: string): boolean {
  const relative = path.relative(root, file);
  return (
    relative !== '' &&
    !relative.startsWith(`..${path.sep}`) &&
    relative !== '..' &&
    !path.isAbsolute(relative)
  );
}
function assertUnprotected(file: string, trustedTempRoot?: string): void {
  if (trustedTempRoot && isInside(file, path.resolve(trustedTempRoot))) return;
  const protectedRoots =
    process.platform === 'win32'
      ? [
          process.env.SystemRoot || 'C:\\Windows',
          process.env.ProgramFiles || 'C:\\Program Files',
          process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
          process.env.ProgramData || 'C:\\ProgramData',
          path.join(os.homedir(), 'AppData'),
        ]
      : [
          '/System',
          '/Library',
          '/Applications',
          '/usr',
          '/bin',
          '/sbin',
          '/etc',
          '/private/etc',
          '/var',
          '/private/var',
          path.join(os.homedir(), 'Library'),
        ];
  for (const root of protectedRoots) {
    const normalized = path.resolve(root);
    if (path.relative(normalized, file) === '' || isInside(file, normalized))
      throw new Error('System and application-data folders cannot be recycled');
  }
}
async function validateRoot(
  root: string,
  deletionScope: boolean,
  trustedTempRoot?: string,
): Promise<string> {
  if (
    typeof root !== 'string' ||
    !path.isAbsolute(root) ||
    root.includes('\0') ||
    root.length > 32_000
  )
    throw new Error('Choose an absolute local folder path');
  if (
    process.platform === 'win32' &&
    (/^\\\\/.test(root) || /^\\\?\?\\/.test(root) || root.slice(2).includes(':'))
  )
    throw new Error('Network, device, and alternate-stream paths are not supported');
  const normalized = path.resolve(root);
  if (deletionScope && (normalized === path.parse(normalized).root || normalized === os.homedir()))
    throw new Error('Choose a project or downloads folder, not a drive or profile root');
  if (trustedTempRoot && path.relative(path.resolve(trustedTempRoot), normalized) !== '')
    throw new Error('Temporary cleanup must stay in the fixed user temp folder');
  if (deletionScope && !trustedTempRoot) assertUnprotected(normalized);
  await assertNoSymlinkAncestors(normalized);
  const stat = await lstat(normalized);
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new Error('Choose an existing folder that is not a symbolic link or junction');
  const canonical = await realpath(normalized);
  if (path.relative(normalized, canonical) !== '')
    throw new Error('Symbolic links and junctions are not followed');
  return canonical;
}
async function assertNoSymlinkAncestors(file: string): Promise<void> {
  let cursor = path.resolve(file);
  while (true) {
    const stat = await lstat(cursor);
    if (stat.isSymbolicLink()) throw new Error('Symbolic links and junctions are not followed');
    const parent = path.dirname(cursor);
    if (parent === cursor) return;
    cursor = parent;
  }
}
