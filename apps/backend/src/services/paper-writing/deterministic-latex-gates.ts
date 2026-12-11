/**
 * Deterministic CS LaTeX compilation, page-budget, visual-rasterization, double-blind hygiene,
 * and clean-/tmp reproducibility gates (T-160 Phase 1).
 *
 * Uses host TeX Live (`pdflatex`, `bibtex`) and Poppler (`pdfinfo`, `pdftotext`, `pdftoppm`)
 * without modifying the source manuscript directory (builds into an isolated artifact directory).
 */

import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  BlindLeakHit,
  DeterministicSubmissionGateReport,
  OverfullHboxWarning,
  VenueProfile,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';

const execFileAsync = promisify(execFile);

const MANUSCRIPT_TEX_SCAN_EXTENSIONS = new Set([
  '.tex',
  '.bib',
  '.sty',
  '.cls',
  '.bst',
]);

const TEXT_SCAN_EXTENSIONS = new Set([
  '.tex',
  '.bib',
  '.sty',
  '.cls',
  '.bst',
  '.md',
  '.txt',
  '.py',
  '.mjs',
  '.js',
  '.ts',
  '.json',
  '.yaml',
  '.yml',
  '.sh',
  '.csv',
  '.tsv',
]);

const SKIPPED_DIRS = new Set([
  '.git',
  'node_modules',
  '__pycache__',
  '.venv',
  'venv',
  'dist',
  'build',
]);

const BUILTIN_HOST_PATH_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'host_macos_home_path', regex: /\/Users\/[A-Za-z0-9._-]+\//g },
  { label: 'host_linux_home_path', regex: /\/home\/[A-Za-z0-9._-]+\//g },
  { label: 'host_windows_home_path', regex: /[A-Za-z]:\\Users\\[A-Za-z0-9._-]+\\/g },
];

export interface ParsedLatexLogResult {
  compile_errors: string[];
  overfull_hbox_warnings: OverfullHboxWarning[];
}

export function parseLatexLogForErrorsAndOverfull(
  logText: string,
  overfullPtLimit: number,
): ParsedLatexLogResult {
  const lines = logText.split(/\r?\n/);
  const compileErrors: string[] = [];
  const overfullWarnings: OverfullHboxWarning[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (line.startsWith('! ')) {
      const nextLine = lines[i + 1] ?? '';
      const lineRef = lines.slice(i + 1, i + 5).find((candidate) => /^l\.\d+/.test(candidate));
      const detail = [line.trim(), lineRef?.trim() || nextLine.trim()].filter(Boolean).join(' | ');
      compileErrors.push(detail);
    }

    const overfullMatch = line.match(/Overfull \\hbox \(([0-9]+(?:\.[0-9]+)?)pt too wide\)/);
    if (overfullMatch) {
      const badnessPt = Number.parseFloat(overfullMatch[1] ?? '0');
      if (Number.isFinite(badnessPt) && badnessPt > overfullPtLimit) {
        const lineMatch = line.match(/lines? (\d+)(?:--(\d+))?/);
        overfullWarnings.push({
          file_hint: null,
          line: lineMatch ? Number.parseInt(lineMatch[1] ?? '0', 10) : null,
          badness_pt: badnessPt,
          raw_line: line.trim(),
        });
      }
    }
  }

  return {
    compile_errors: compileErrors,
    overfull_hbox_warnings: overfullWarnings,
  };
}

export interface PageBudgetAnalysis {
  total_page_count: number;
  body_page_count: number;
  references_start_page: number | null;
  page_budget_ok: boolean;
  page_budget_detail: string;
}

export function analyzePageBudgetFromPdfText(
  pagesText: readonly string[],
  venueProfile: VenueProfile,
): PageBudgetAnalysis {
  const totalPageCount = pagesText.length;
  const refRegex = new RegExp(venueProfile.references_heading_pattern, 'm');

  let referencesStartPage: number | null = null;
  let referencesStartsAtPageTop = false;

  for (let idx = 0; idx < pagesText.length; idx += 1) {
    const pageText = pagesText[idx] ?? '';
    const match = refRegex.exec(pageText);
    if (!match) continue;

    referencesStartPage = idx + 1;
    const beforeHeading = pageText.slice(0, match.index);
    const substantiveLinesBeforeHeading = beforeHeading
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter((item) => {
        if (!item) return false;
        // Ignore standalone page numbers and review margin line numbers (e.g., acmart review mode).
        if (/^\d+$/.test(item)) return false;
        // Ignore standard conference running headers (e.g., "Anon.", "Anonymous Author(s)", "SIGIR Submission, 2026, Blind Review").
        if (/^(Anon\.?|Anonymous(\s+Author(\(s\))?)?\.?)$/i.test(item)) return false;
        if (/^(SIGIR|ACL|EMNLP|VLDB|PVLDB|WWW|NeurIPS|ICML|ICLR|KDD|Proceedings)\b/i.test(item) && item.length <= 90) {
          return false;
        }
        if (item.length <= 50 && !/[.!?]$/.test(item)) return false;
        return true;
      });
    referencesStartsAtPageTop = substantiveLinesBeforeHeading.length === 0;
    break;
  }

  let bodyPageCount: number;
  if (referencesStartPage === null) {
    bodyPageCount = totalPageCount;
  } else if (referencesStartsAtPageTop) {
    bodyPageCount = Math.max(0, referencesStartPage - 1);
  } else {
    bodyPageCount = referencesStartPage;
  }

  const withinBodyLimit = bodyPageCount <= venueProfile.body_page_limit;
  const withinTotalLimit = venueProfile.references_unlimited
    ? true
    : totalPageCount <= venueProfile.body_page_limit;
  const pageBudgetOk = withinBodyLimit && withinTotalLimit;

  const detail =
    referencesStartPage === null
      ? `Total pages=${totalPageCount}, no REFERENCES heading detected; body=${bodyPageCount}/${venueProfile.body_page_limit} (${pageBudgetOk ? 'OK' : 'EXCEEDED'}).`
      : `Total pages=${totalPageCount}, body=${bodyPageCount}/${venueProfile.body_page_limit}, references start on page ${referencesStartPage} (${referencesStartsAtPageTop ? 'pure references page' : 'shared with body text'}) -> ${pageBudgetOk ? 'OK' : 'EXCEEDED'}.`;

  return {
    total_page_count: totalPageCount,
    body_page_count: bodyPageCount,
    references_start_page: referencesStartPage,
    page_budget_ok: pageBudgetOk,
    page_budget_detail: detail,
  };
}

export function scanTextForBlindLeaks(
  content: string,
  filePath: string,
  forbiddenTerms: readonly string[],
  includeBuiltinHostPaths: boolean,
): BlindLeakHit[] {
  const hits: BlindLeakHit[] = [];
  const normalizedTerms = forbiddenTerms
    .map((term) => term.trim())
    .filter((term) => term.length > 0);
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const lowerLine = line.toLowerCase();

    for (const term of normalizedTerms) {
      if (lowerLine.includes(term.toLowerCase())) {
        hits.push({
          file_path: filePath,
          line: i + 1,
          matched_term: term,
          snippet: line.trim().slice(0, 160),
        });
      }
    }

    if (includeBuiltinHostPaths) {
      for (const pattern of BUILTIN_HOST_PATH_PATTERNS) {
        pattern.regex.lastIndex = 0;
        const match = pattern.regex.exec(line);
        if (match) {
          hits.push({
            file_path: filePath,
            line: i + 1,
            matched_term: `${pattern.label}:${match[0]}`,
            snippet: line.trim().slice(0, 160),
          });
        }
      }
    }
  }

  return hits;
}

async function collectScannableTextFiles(
  rootDir: string,
  allowedExtensions: ReadonlySet<string> = TEXT_SCAN_EXTENSIONS,
): Promise<string[]> {
  const collected: string[] = [];
  let entries;
  try {
    entries = await readdir(rootDir, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }

  for (const entry of entries) {
    if (SKIPPED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      collected.push(...(await collectScannableTextFiles(fullPath, allowedExtensions)));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (allowedExtensions.has(ext)) {
        collected.push(fullPath);
      }
    }
  }
  return collected.sort();
}

async function runExecCommand(
  binary: string,
  args: readonly string[],
  options: { cwd: string; timeoutMs: number; env?: NodeJS.ProcessEnv },
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(binary, [...args], {
      cwd: options.cwd,
      timeout: options.timeoutMs,
      maxBuffer: 25 * 1024 * 1024,
      env: options.env ?? process.env,
    });
    return { exitCode: 0, stdout, stderr };
  } catch (error) {
    const err = error as { code?: number | string; stdout?: string; stderr?: string; message?: string };
    return {
      exitCode: typeof err.code === 'number' ? err.code : 1,
      stdout: typeof err.stdout === 'string' ? err.stdout : '',
      stderr: typeof err.stderr === 'string' ? err.stderr : String(err.message ?? error),
    };
  }
}

export async function runCleanTmpReproCheck(options: {
  sourceRoot: string;
  command: string;
  timeoutMs: number;
}): Promise<{ status: 'passed' | 'failed'; detail: string }> {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'paper-writing-repro-'));
  try {
    await cp(options.sourceRoot, tempRoot, {
      recursive: true,
      filter: (src) => !SKIPPED_DIRS.has(path.basename(src)),
    });
    const cleanEnv: NodeJS.ProcessEnv = {
      PATH: process.env.PATH ?? '/usr/bin:/bin:/usr/local/bin',
      HOME: tempRoot,
      TMPDIR: tempRoot,
      LANG: 'en_US.UTF-8',
    };
    const result = await runExecCommand('/bin/sh', ['-c', options.command], {
      cwd: tempRoot,
      timeoutMs: options.timeoutMs,
      env: cleanEnv,
    });
    if (result.exitCode === 0) {
      return {
        status: 'passed',
        detail: `Clean /tmp reproducibility check passed (exit 0).`,
      };
    }
    const tail = `${result.stderr}\n${result.stdout}`.trim().slice(-400);
    return {
      status: 'failed',
      detail: `Clean /tmp reproducibility check failed (exit ${result.exitCode}): ${tail}`,
    };
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
}

export interface RunDeterministicSubmissionGatesOptions {
  workspaceRoot: string;
  manuscriptEntryTex: string;
  venueProfile: VenueProfile;
  artifactDir: string;
  forbiddenIdentityTerms: readonly string[];
  supplementRoot?: string | null;
  reproCommand?: string | null;
  reproTimeoutMs?: number;
  renderPages?: boolean;
  compileTimeoutMs?: number;
}

export async function runDeterministicSubmissionGates(
  options: RunDeterministicSubmissionGatesOptions,
): Promise<DeterministicSubmissionGateReport> {
  const checkedAt = new Date().toISOString();
  const compileTimeoutMs = options.compileTimeoutMs ?? 120_000;
  const resolvedWorkspace = path.resolve(options.workspaceRoot);
  const sourceTexPath = path.isAbsolute(options.manuscriptEntryTex)
    ? options.manuscriptEntryTex
    : path.join(resolvedWorkspace, options.manuscriptEntryTex);
  const texDir = path.dirname(sourceTexPath);
  const texFileName = path.basename(sourceTexPath);
  const texStem = texFileName.replace(/\.tex$/i, '');

  const buildDir = path.join(options.artifactDir, 'latex-build');
  const renderedDir = path.join(options.artifactDir, 'rendered-pages');
  await rm(buildDir, { recursive: true, force: true });
  await rm(renderedDir, { recursive: true, force: true });
  await mkdir(buildDir, { recursive: true });
  await mkdir(renderedDir, { recursive: true });

  // Copy manuscript directory into isolated buildDir so pdflatex aux artifacts never pollute source.
  await cp(texDir, buildDir, {
    recursive: true,
    filter: (src) => !SKIPPED_DIRS.has(path.basename(src)),
  });

  const pdflatexArgs = ['-interaction=nonstopmode', '-halt-on-error', texFileName];
  let passResult = await runExecCommand('pdflatex', pdflatexArgs, {
    cwd: buildDir,
    timeoutMs: compileTimeoutMs,
  });

  if (passResult.exitCode === 0) {
    const auxPath = path.join(buildDir, `${texStem}.aux`);
    const auxContent = await readFile(auxPath, 'utf8').catch(() => '');
    if (auxContent.includes('\\bibdata{')) {
      await runExecCommand('bibtex', [texStem], {
        cwd: buildDir,
        timeoutMs: compileTimeoutMs,
      });
      passResult = await runExecCommand('pdflatex', pdflatexArgs, {
        cwd: buildDir,
        timeoutMs: compileTimeoutMs,
      });
    }
    if (passResult.exitCode === 0) {
      passResult = await runExecCommand('pdflatex', pdflatexArgs, {
        cwd: buildDir,
        timeoutMs: compileTimeoutMs,
      });
    }
  }

  const logPath = path.join(buildDir, `${texStem}.log`);
  const logText = await readFile(logPath, 'utf8').catch(() => passResult.stdout);
  const parsedLog = parseLatexLogForErrorsAndOverfull(logText, options.venueProfile.overfull_pt_limit);
  const compileErrors = [...parsedLog.compile_errors];
  if (passResult.exitCode !== 0 && compileErrors.length === 0) {
    compileErrors.push(
      `pdflatex exited with code ${passResult.exitCode}: ${(passResult.stderr || passResult.stdout).slice(-300)}`,
    );
  }
  const compileOk = passResult.exitCode === 0 && compileErrors.length === 0;
  const compiledPdfPath = compileOk ? path.join(buildDir, `${texStem}.pdf`) : null;

  let totalPageCount: number | null = null;
  let bodyPageCount: number | null = null;
  let referencesStartPage: number | null = null;
  let pageBudgetOk = false;
  let pageBudgetDetail = 'Skipped page-budget check because LaTeX compilation failed.';
  let pdfTextForBlindScan = '';
  const renderedPagePngs: string[] = [];

  if (compiledPdfPath) {
    const pdfInfoResult = await runExecCommand('pdfinfo', [compiledPdfPath], {
      cwd: buildDir,
      timeoutMs: 30_000,
    });
    const pagesMatch = pdfInfoResult.stdout.match(/^Pages:\s+(\d+)/m);
    const pdfInfoPageCount = pagesMatch ? Number.parseInt(pagesMatch[1] ?? '0', 10) : null;

    const pdfTextResult = await runExecCommand('pdftotext', [compiledPdfPath, '-'], {
      cwd: buildDir,
      timeoutMs: 30_000,
    });
    pdfTextForBlindScan = pdfTextResult.stdout;
    const rawPages = pdfTextResult.stdout.split('\f');
    // pdftotext appends a trailing form-feed producing one empty trailing element
    if (rawPages.length > 0 && rawPages[rawPages.length - 1]?.trim() === '') {
      rawPages.pop();
    }
    while (pdfInfoPageCount !== null && rawPages.length < pdfInfoPageCount) {
      rawPages.push('');
    }
    const analysis = analyzePageBudgetFromPdfText(rawPages, options.venueProfile);
    totalPageCount = pdfInfoPageCount ?? analysis.total_page_count;
    bodyPageCount = analysis.body_page_count;
    referencesStartPage = analysis.references_start_page;
    pageBudgetOk = analysis.page_budget_ok;
    pageBudgetDetail = analysis.page_budget_detail;

    if (options.renderPages !== false) {
      const ppmResult = await runExecCommand(
        'pdftoppm',
        ['-png', '-r', '150', compiledPdfPath, path.join(renderedDir, 'page')],
        { cwd: buildDir, timeoutMs: 60_000 },
      );
      if (ppmResult.exitCode === 0) {
        const files = await readdir(renderedDir);
        for (const file of files.filter((item) => item.endsWith('.png')).sort()) {
          renderedPagePngs.push(path.join(renderedDir, file));
        }
      }
    }
  }

  // Double-blind hygiene scan across LaTeX manuscript sources, compiled PDF text, and all supplement text files
  const blindLeakHits: BlindLeakHit[] = [];
  if (options.venueProfile.double_blind) {
    const filesToScan = new Set<string>(
      await collectScannableTextFiles(texDir, MANUSCRIPT_TEX_SCAN_EXTENSIONS),
    );
    if (options.supplementRoot) {
      const resolvedSupplement = path.isAbsolute(options.supplementRoot)
        ? options.supplementRoot
        : path.join(resolvedWorkspace, options.supplementRoot);
      for (const file of await collectScannableTextFiles(resolvedSupplement, TEXT_SCAN_EXTENSIONS)) {
        filesToScan.add(file);
      }
    }

    for (const filePath of Array.from(filesToScan).sort()) {
      const content = await readFile(filePath, 'utf8').catch(() => '');
      const relPath = path.relative(resolvedWorkspace, filePath).replaceAll('\\', '/');
      blindLeakHits.push(
        ...scanTextForBlindLeaks(content, relPath, options.forbiddenIdentityTerms, true),
      );
    }

    if (pdfTextForBlindScan) {
      blindLeakHits.push(
        ...scanTextForBlindLeaks(
          pdfTextForBlindScan,
          `${texStem}.pdf (extracted text)`,
          options.forbiddenIdentityTerms,
          true,
        ),
      );
    }
  }
  const blindHygieneOk = !options.venueProfile.double_blind || blindLeakHits.length === 0;

  let reproCheckStatus: 'passed' | 'failed' | 'skipped' = 'skipped';
  let reproCheckDetail = 'No repro_command declared for this project.';
  if (options.reproCommand && options.reproCommand.trim().length > 0) {
    const reproRoot = options.supplementRoot
      ? path.isAbsolute(options.supplementRoot)
        ? options.supplementRoot
        : path.join(resolvedWorkspace, options.supplementRoot)
      : resolvedWorkspace;
    const reproResult = await runCleanTmpReproCheck({
      sourceRoot: reproRoot,
      command: options.reproCommand,
      timeoutMs: options.reproTimeoutMs ?? 120_000,
    });
    reproCheckStatus = reproResult.status;
    reproCheckDetail = reproResult.detail;
  }

  const allGatesPassed =
    compileOk &&
    parsedLog.overfull_hbox_warnings.length === 0 &&
    pageBudgetOk &&
    blindHygieneOk &&
    reproCheckStatus !== 'failed';

  return {
    checked_at: checkedAt,
    manuscript_tex_path: sourceTexPath,
    compiled_pdf_path: compiledPdfPath,
    compile_ok: compileOk,
    compile_errors: compileErrors,
    overfull_hbox_count: parsedLog.overfull_hbox_warnings.length,
    overfull_hbox_warnings: parsedLog.overfull_hbox_warnings,
    total_page_count: totalPageCount,
    body_page_count: bodyPageCount,
    references_start_page: referencesStartPage,
    page_budget_ok: pageBudgetOk,
    page_budget_detail: pageBudgetDetail,
    rendered_page_pngs: renderedPagePngs,
    blind_leak_hits: blindLeakHits,
    blind_hygiene_ok: blindHygieneOk,
    repro_check_status: reproCheckStatus,
    repro_check_detail: reproCheckDetail,
    all_gates_passed: allGatesPassed,
  };
}
