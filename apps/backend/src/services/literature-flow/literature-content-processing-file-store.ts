import path from 'node:path';
import type { LiteratureContentProcessingStorageRootsDTO } from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import {
  N7ProtectedAccessError,
  writeUnprotectedFileAtomically,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { AppError } from '../../errors/app-error.js';
import { sha256Text } from '../literature-content-processing-utils.js';
import {
  resolveDefaultLiteratureContentProcessingRoot,
  type LiteratureContentProcessingSettingsService,
} from '../literature-content-processing-settings-service.js';

export type StoredContentArtifact = {
  path: string;
  checksum: string;
  byteSize: number;
};

export class LiteratureContentProcessingFileStore {
  constructor(private readonly settingsService?: LiteratureContentProcessingSettingsService) {}

  async writeTextArtifact(input: {
    root: keyof LiteratureContentProcessingStorageRootsDTO;
    literatureId: string;
    fileName: string;
    text: string;
  }): Promise<StoredContentArtifact> {
    const root = await this.resolveRoot(input.root);
    const directory = path.join(root, this.safePathSegment(input.literatureId));
    const filePath = path.join(directory, this.safePathSegment(input.fileName));
    // R36-P1-1: Write literature content-processing artifacts exclusively through the shared
    // N7-guarded atomic writer (holding path-reservations.lock and rejecting symlinks/N7 inodes).
    try {
      await writeUnprotectedFileAtomically(filePath, input.text, {
        ...this.settingsService?.getGuardOptions?.(),
        mode: 0o644,
      });
    } catch (error) {
      if (error instanceof N7ProtectedAccessError) {
        throw new AppError(403, 'N7_PROTECTED_PATH_ACCESS_DENIED', error.message, error.details);
      }
      throw error;
    }
    return {
      path: filePath,
      checksum: sha256Text(input.text),
      byteSize: Buffer.byteLength(input.text, 'utf8'),
    };
  }

  async writeJsonArtifact(input: {
    root: keyof LiteratureContentProcessingStorageRootsDTO;
    literatureId: string;
    fileName: string;
    payload: Record<string, unknown>;
  }): Promise<StoredContentArtifact> {
    return this.writeTextArtifact({
      root: input.root,
      literatureId: input.literatureId,
      fileName: input.fileName,
      text: `${JSON.stringify(input.payload, null, 2)}\n`,
    });
  }

  private async resolveRoot(root: keyof LiteratureContentProcessingStorageRootsDTO): Promise<string> {
    if (this.settingsService) {
      return this.settingsService.resolveStorageRoot(root);
    }
    return path.join(resolveDefaultLiteratureContentProcessingRoot(), this.defaultRootSegment(root));
  }

  private defaultRootSegment(root: keyof LiteratureContentProcessingStorageRootsDTO): string {
    switch (root) {
      case 'raw_files':
        return 'raw';
      case 'normalized_text':
        return 'normalized';
      case 'artifacts_cache':
        return 'artifacts';
      case 'indexes':
        return 'indexes';
      case 'exports':
        return 'exports';
    }
  }

  private safePathSegment(value: string): string {
    const cleaned = value.trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    return cleaned || 'artifact';
  }
}
