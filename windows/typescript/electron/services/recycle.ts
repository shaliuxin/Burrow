import type { ActivityEntry, RecycleResult, ScanEntry } from '../../src/shared/contracts';
import { createI18n, type I18n } from '../../src/shared/i18n';
import type { ScanService } from './scanner';

interface RecycleDependencies {
  scanner: Pick<ScanService, 'validateRecycle' | 'revalidateEntry' | 'markRecycled' | 'getResult'>;
  confirm: (selected: ScanEntry[]) => Promise<boolean>;
  trash: (file: string) => Promise<void>;
  record: (entry: Omit<ActivityEntry, 'id' | 'timestamp'>) => unknown;
  flush: () => Promise<void>;
  shouldStop: () => boolean;
  text?: I18n;
}

/** Runs the reviewed operation in order, persisting each receipt before moving another item. */
export async function recycleReviewed(
  scanId: string,
  ids: string[],
  { scanner, confirm, trash, record, flush, shouldStop, text }: RecycleDependencies,
): Promise<RecycleResult> {
  const { t, tp } = text ?? createI18n('en');
  let recycled = 0;
  const recycledIds: string[] = [];
  let bytes = 0;
  const failures: string[] = [];
  let saveFailureNoted = false;
  let selected: ScanEntry[];
  try {
    selected = await scanner.validateRecycle(scanId, ids);
  } catch (error) {
    if (shouldStop()) return { recycled, recycledIds, bytes, failures, cancelled: true };
    throw error;
  }
  if (shouldStop() || !(await confirm(selected)) || shouldStop())
    return { recycled, recycledIds, bytes, failures, cancelled: true };

  record({
    title: t('activity.recycle.startTitle'),
    detail: tp('activity.recycle.startDetail', selected.length, {
      n: selected.length,
      root: scanner.getResult(scanId)?.root ?? t('activity.recycle.scannedFolder'),
    }),
    status: 'partial',
    bytes: 0,
  });
  await flush();
  for (const item of selected) {
    if (shouldStop()) break;
    try {
      const checked = await scanner.revalidateEntry(scanId, item.id);
      if (shouldStop()) break;
      await trash(checked.path);
      scanner.markRecycled(scanId, item.id);
      recycled++;
      recycledIds.push(item.id);
      bytes += checked.bytes;
      record({
        title: t('activity.recycle.movedTitle'),
        detail: checked.path,
        status: 'success',
        bytes: checked.bytes,
      });
    } catch (error) {
      if (shouldStop()) break;
      failures.push(
        `${item.name}: ${error instanceof Error ? error.message : t('activity.recycle.failedFallback')}`,
      );
      record({
        title: t('activity.recycle.itemFailedTitle'),
        detail: failures.at(-1)!,
        status: 'error',
        bytes: 0,
      });
    }
    // Stop on a save failure, but still return exact native outcomes to the interface.
    try {
      await flush();
    } catch {
      failures.push(t('activity.recycle.saveStopped'));
      saveFailureNoted = true;
      break;
    }
  }
  const cancelled = shouldStop();
  record({
    title: t('activity.recycle.doneTitle'),
    detail: t('activity.recycle.doneDetail', {
      moved: recycled,
      failed: failures.length,
      stopped: cancelled ? t('activity.recycle.stoppedSuffix') : '',
      failures: failures.length ? `\n${failures.join('\n')}` : '',
    }),
    status: cancelled ? 'cancelled' : failures.length ? 'partial' : 'success',
    bytes,
  });
  try {
    await flush();
  } catch {
    if (!saveFailureNoted) failures.push(t('activity.recycle.savePartial'));
  }
  return { recycled, recycledIds, bytes, failures, cancelled };
}
