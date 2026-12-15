import fs from 'node:fs/promises';
import path from 'node:path';

const GITHUB_API_BASE = 'https://api.github.com';
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const BLOB_UPLOAD_CONCURRENCY = 6;

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  'dev-dist',
  '.git',
  '.aistudio',
  'android',
  'ios',
  'build',
  'release',
  'coverage',
  '.playwright-cli',
]);

const EXCLUDED_FILES = new Set([
  '.DS_Store',
  'Thumbs.db',
  'package-lock.json',
  'bun.lock',
]);

export interface CollectedProjectFile {
  path: string;
  contentBase64: string;
  size: number;
}

export function shouldExcludeEntry(
  relPosixPath: string,
  isDirectory: boolean,
): boolean {
  const normalized = relPosixPath.replace(/^\/+/, '');
  if (!normalized) return true;
  const segments = normalized.split('/');
  const baseName = segments[segments.length - 1] || '';

  if (isDirectory) {
    return EXCLUDED_DIRS.has(baseName);
  }

  for (let i = 0; i < segments.length - 1; i += 1) {
    if (EXCLUDED_DIRS.has(segments[i] || '')) return true;
  }

  if (EXCLUDED_FILES.has(baseName)) return true;
  if (
    baseName.endsWith('.log') ||
    baseName.endsWith('.keystore') ||
    baseName.endsWith('.jks') ||
    baseName.endsWith('.p12') ||
    baseName.endsWith('.pem')
  ) {
    return true;
  }
  if (
    (baseName === '.env' || baseName.startsWith('.env.')) &&
    baseName !== '.env.example'
  ) {
    return true;
  }

  return false;
}

export async function collectProjectFiles(
  workspaceRoot: string,
): Promise<CollectedProjectFile[]> {
  const resolvedRoot = path.resolve(workspaceRoot);
  const rootPrefix = resolvedRoot.endsWith(path.sep)
    ? resolvedRoot
    : `${resolvedRoot}${path.sep}`;
  const collected: CollectedProjectFile[] = [];

  async function walk(currentDir: string, relDirPosix: string): Promise<void> {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;

      const relPosix = relDirPosix ? `${relDirPosix}/${entry.name}` : entry.name;
      const isDir = entry.isDirectory();

      if (shouldExcludeEntry(relPosix, isDir)) continue;

      const fullPath = path.resolve(currentDir, entry.name);
      if (!fullPath.startsWith(rootPrefix)) continue;

      if (isDir) {
        await walk(fullPath, relPosix);
      } else if (entry.isFile()) {
        const stat = await fs.stat(fullPath);
        if (stat.size > MAX_FILE_BYTES) continue;
        const buffer = await fs.readFile(fullPath);
        collected.push({
          path: relPosix,
          contentBase64: buffer.toString('base64'),
          size: stat.size,
        });
      }
    }
  }

  await walk(resolvedRoot, '');
  collected.sort((a, b) => a.path.localeCompare(b.path));
  return collected;
}

function githubApiHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Guru-Admin-Pro-App',
    'Content-Type': 'application/json',
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function runWorker(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx]!);
    }
  }

  const workerCount = Math.min(limit, Math.max(1, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

export interface PushProjectOptions {
  token: string;
  owner: string;
  repo: string;
  branch?: string;
  workspaceRoot: string;
  commitMessage?: string;
  fetchFn?: typeof fetch;
}

export interface PushProjectResult {
  branch: string;
  commitSha: string;
  commitUrl: string;
  fileCount: number;
  workflowPath: string;
}

export async function pushProjectToGitHub(
  options: PushProjectOptions,
): Promise<PushProjectResult> {
  const {
    token,
    owner,
    repo,
    workspaceRoot,
    commitMessage = `chore: sync GURU ADMIN PRO source & Android APK workflow (${new Date().toISOString()})`,
    fetchFn = globalThis.fetch,
  } = options;

  const headers = githubApiHeaders(token);
  const repoBaseUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  const repoResp = await fetchFn(repoBaseUrl, { headers });
  if (!repoResp.ok) {
    const errBody = (await repoResp.json().catch(() => ({}))) as { message?: string };
    throw new Error(errBody.message || 'Gagal mengakses repositori GitHub.');
  }
  const repoInfo = (await repoResp.json()) as {
    default_branch?: string;
    html_url?: string;
  };
  const targetBranch = options.branch || repoInfo.default_branch || 'main';
  const encodedBranch = targetBranch
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');

  const files = await collectProjectFiles(workspaceRoot);
  if (files.length === 0) {
    throw new Error('Tidak ada file proyek yang dapat dikirim ke GitHub.');
  }

  let refResp = await fetchFn(
    `${repoBaseUrl}/git/ref/heads/${encodedBranch}`,
    { headers },
  );

  // Empty repositories return 404 or 409 on Git Data endpoints until seeded with an initial commit
  if (refResp.status === 404 || refResp.status === 409) {
    const seedResp = await fetchFn(`${repoBaseUrl}/contents/README.md`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: 'chore: initialize repository for GURU ADMIN PRO',
        content: Buffer.from(
          '# GURU ADMIN PRO\n\nSistem Administrasi Guru SMA & Build Android APK.\n',
          'utf8',
        ).toString('base64'),
        branch: targetBranch,
      }),
    });
    if (!seedResp.ok) {
      const seedErr = (await seedResp.json().catch(() => ({}))) as { message?: string };
      throw new Error(
        seedErr.message || 'Gagal menginisialisasi branch awal di repositori GitHub.',
      );
    }
    refResp = await fetchFn(
      `${repoBaseUrl}/git/ref/heads/${encodedBranch}`,
      { headers },
    );
  }

  if (!refResp.ok) {
    const refErr = (await refResp.json().catch(() => ({}))) as { message?: string };
    throw new Error(refErr.message || `Branch ${targetBranch} tidak ditemukan di repositori.`);
  }

  const refData = (await refResp.json()) as { object?: { sha?: string } };
  const headCommitSha = refData.object?.sha;
  if (!headCommitSha) {
    throw new Error('SHA commit terakhir repositori tidak tersedia.');
  }

  const headCommitResp = await fetchFn(
    `${repoBaseUrl}/git/commits/${encodeURIComponent(headCommitSha)}`,
    { headers },
  );
  if (!headCommitResp.ok) {
    throw new Error('Gagal membaca commit terakhir dari GitHub.');
  }
  const headCommitData = (await headCommitResp.json()) as { tree?: { sha?: string } };
  const baseTreeSha = headCommitData.tree?.sha;
  if (!baseTreeSha) {
    throw new Error('Base tree SHA repositori tidak ditemukan.');
  }

  const treeEntries = await mapWithConcurrency(
    files,
    BLOB_UPLOAD_CONCURRENCY,
    async (file) => {
      const blobResp = await fetchFn(`${repoBaseUrl}/git/blobs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          content: file.contentBase64,
          encoding: 'base64',
        }),
      });
      if (!blobResp.ok) {
        const blobErr = (await blobResp.json().catch(() => ({}))) as { message?: string };
        throw new Error(
          blobErr.message || `Gagal mengunggah file ${file.path} ke GitHub.`,
        );
      }
      const blobData = (await blobResp.json()) as { sha?: string };
      if (!blobData.sha) {
        throw new Error(`Blob SHA kosong untuk file ${file.path}.`);
      }
      return {
        path: file.path,
        mode: '100644' as const,
        type: 'blob' as const,
        sha: blobData.sha,
      };
    },
  );

  const treeResp = await fetchFn(`${repoBaseUrl}/git/trees`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      base_tree: baseTreeSha,
      tree: treeEntries,
    }),
  });
  if (!treeResp.ok) {
    const treeErr = (await treeResp.json().catch(() => ({}))) as { message?: string };
    throw new Error(treeErr.message || 'Gagal membuat Git tree di GitHub.');
  }
  const treeData = (await treeResp.json()) as { sha?: string };
  if (!treeData.sha) {
    throw new Error('Git tree SHA tidak tersedia.');
  }

  const commitResp = await fetchFn(`${repoBaseUrl}/git/commits`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      message: commitMessage,
      tree: treeData.sha,
      parents: [headCommitSha],
    }),
  });
  if (!commitResp.ok) {
    const commitErr = (await commitResp.json().catch(() => ({}))) as { message?: string };
    throw new Error(commitErr.message || 'Gagal membuat commit baru di GitHub.');
  }
  const commitData = (await commitResp.json()) as {
    sha?: string;
    html_url?: string;
  };
  if (!commitData.sha) {
    throw new Error('Commit SHA baru tidak tersedia.');
  }

  const updateRefResp = await fetchFn(
    `${repoBaseUrl}/git/refs/heads/${encodedBranch}`,
    {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        sha: commitData.sha,
        force: false,
      }),
    },
  );
  if (!updateRefResp.ok) {
    const refPatchErr = (await updateRefResp.json().catch(() => ({}))) as { message?: string };
    throw new Error(
      refPatchErr.message || 'Gagal memperbarui branch utama di GitHub.',
    );
  }

  const htmlRepoUrl =
    repoInfo.html_url || `https://github.com/${owner}/${repo}`;

  return {
    branch: targetBranch,
    commitSha: commitData.sha,
    commitUrl: commitData.html_url || `${htmlRepoUrl}/commit/${commitData.sha}`,
    fileCount: treeEntries.length,
    workflowPath: '.github/workflows/build-native-apps.yml',
  };
}
