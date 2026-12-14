/**
 * Vault file filtering logic.
 * Enforces dynamic blacklist rules for folders, files, and prefixes,
 * plus protection against re-exporting previous export outputs.
 */

import { isAbsoluteOutputPath, resolveConsolidatedExtensionPaths, resolveOutputPath, vaultRelativeOutputPath } from './outputTarget';

export interface FilterOptions {
	scopeRoot: string;
	excludedFolders: string[];
	excludedFiles: string[];
	excludedPrefixes: string[];
	includeCanvas?: boolean;
	/** When set, only this exact vault-relative path is included. */
	onlyPath?: string;
	/**
	 * Configured output locations (consolidated files, ZIP, split folder)
	 * expressed as vault-relative paths. Any file equal to, or inside, one
	 * of these paths is never exported — this prevents previous exports
	 * from being re-ingested on the next run (feedback loop).
	 */
	reservedPaths?: string[];
}

interface CompiledReservedPath {
	norm: string;
	folderPrefix: string;
	partPrefix?: string;
	lowerPartPrefix?: string;
	lowerExt?: string;
	folder?: string;
}

export interface CompiledFilter {
	scopeRootNorm: string;
	includeCanvas: boolean;
	onlyPathNorm: string;
	reservedPathsNorm: string[];
	reservedMatchers: CompiledReservedPath[];
	excludedFilesNorm: string[];
	excludedFilesSet: ReadonlySet<string>;
	excludedFileSuffixes: string[];
	excludedFoldersNorm: string[];
	excludedFoldersSet: ReadonlySet<string>;
	excludedFolderPrefixes: string[];
	excludedPrefixesNorm: string[];
}

function compileReservedPath(normReserved: string): CompiledReservedPath {
	const compiled: CompiledReservedPath = {
		norm: normReserved,
		folderPrefix: normReserved + '/',
	};
	const lastDotReserved = normReserved.lastIndexOf('.');
	if (lastDotReserved > 0) {
		const reservedStem = normReserved.slice(0, lastDotReserved);
		const lastSlashReserved = reservedStem.lastIndexOf('/');
		compiled.partPrefix = reservedStem + ' - Part ';
		compiled.lowerPartPrefix = reservedStem.toLowerCase() + ' - part ';
		compiled.lowerExt = normReserved.slice(lastDotReserved).toLowerCase();
		compiled.folder = lastSlashReserved > 0 ? reservedStem.slice(0, lastSlashReserved) : '';
	}
	return compiled;
}

function matchesCompiledReserved(normPath: string, reserved: CompiledReservedPath): boolean {
	if (normPath === reserved.norm || normPath.startsWith(reserved.folderPrefix)) {
		return true;
	}
	if (!reserved.partPrefix || !reserved.lowerPartPrefix || !reserved.lowerExt) {
		return false;
	}
	const lastDotPath = normPath.lastIndexOf('.');
	if (lastDotPath <= 0) {
		return false;
	}
	if (normPath.slice(lastDotPath).toLowerCase() !== reserved.lowerExt) {
		return false;
	}
	const pathStem = normPath.slice(0, lastDotPath);
	if (pathStem.startsWith(reserved.partPrefix) && /^\d+$/.test(pathStem.slice(reserved.partPrefix.length))) {
		return true;
	}
	const lowerPathStem = pathStem.toLowerCase();
	if (lowerPathStem.startsWith(reserved.lowerPartPrefix) && /^\d+$/.test(lowerPathStem.slice(reserved.lowerPartPrefix.length))) {
		const lastSlashPath = pathStem.lastIndexOf('/');
		const folderPath = lastSlashPath > 0 ? pathStem.slice(0, lastSlashPath) : '';
		if (reserved.folder === folderPath) {
			return true;
		}
	}
	return false;
}

export function compileFilter(options: FilterOptions): CompiledFilter {
	const reservedPathsNorm = (options.reservedPaths ?? []).map((p) => pathKey(p)).filter(Boolean);
	const excludedFilesNorm = options.excludedFiles.map((f) => pathKey(f).toLowerCase()).filter(Boolean);
	const excludedFoldersNorm = options.excludedFolders.map((f) => pathKey(f).toLowerCase()).filter(Boolean);
	const excludedPrefixesNorm = options.excludedPrefixes.map((p) => pathKey(p).toLowerCase()).filter(Boolean);
	return {
		scopeRootNorm: options.scopeRoot ? pathKey(options.scopeRoot) : '',
		includeCanvas: Boolean(options.includeCanvas),
		onlyPathNorm: options.onlyPath ? pathKey(options.onlyPath) : '',
		reservedPathsNorm,
		reservedMatchers: reservedPathsNorm.map(compileReservedPath),
		excludedFilesNorm,
		excludedFilesSet: new Set(excludedFilesNorm),
		excludedFileSuffixes: excludedFilesNorm.filter((f) => f.includes('/')).map((f) => '/' + f),
		excludedFoldersNorm,
		excludedFoldersSet: new Set(excludedFoldersNorm),
		excludedFolderPrefixes: excludedFoldersNorm.filter((f) => f.includes('/')).map((f) => f + '/'),
		excludedPrefixesNorm,
	};
}

/**
 * Normalizes a path to forward slashes without leading/trailing slashes.
 */
export function normalizePath(p: string): string {
	const parts: string[] = [];
	for (const part of p.trim().replace(/\\/g, '/').split('/')) {
		if (!part || part === '.') continue;
		if (part === '..') {
			if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
			else parts.push(part);
			continue;
		}
		parts.push(part);
	}
	return parts.join('/');
}

/**
 * Comparison-only key: NFC text matches NFD disk names without renaming either.
 * Canonically equivalent Linux names intentionally share a key for portable exports.
 */
export function pathKey(value: string): string {
	return normalizePath(value).normalize('NFC');
}

/** Matches a selected tag against Obsidian tags, including nested tags. */
export function matchesTag(tags: readonly string[], selectedTag: string): boolean {
	const normalizeTag = (tag: string): string =>
		tag.trim().replace(/^#+/, '').replace(/^\/+|\/+$/g, '').toLowerCase();
	const selected = normalizeTag(selectedTag);
	if (!selected) return false;
	return tags.some((tag) => {
		const value = normalizeTag(tag);
		return value === selected || value.startsWith(selected + '/');
	});
}

/** Tag filters apply to Markdown notes only; Canvas files have no tag scope. */
export function isTagScopeMatch(filePath: string, tags: readonly string[], selectedTag: string): boolean {
	if (!selectedTag.trim()) return true;
	if (filePath.toLowerCase().endsWith('.canvas')) return false;
	return matchesTag(tags, selectedTag);
}

/** Suffix of the files produced by "Export current note as clean Markdown". */
export const CLEAN_EXPORT_SUFFIX = ' (clean export).md';

/** True when the file is one of our own clean-export artifacts (never re-exported, regardless of extension). */
export function isCleanExportArtifact(fileName: string): boolean {
	return / \(clean export\)(?: - Part \d+)?\.[^/\\]+$/i.test(fileName);
}

/**
 * Returns true if a path matches a reserved output destination or any of its chunked parts
 * (e.g. "Vault export - Part 1.md" for reserved "Vault export.md").
 */
export function isReservedPathMatch(normPath: string, normReserved: string): boolean {
	return matchesCompiledReserved(normPath, compileReservedPath(normReserved));
}

/**
 * Checks if a file path is included according to blacklist criteria.
 * Supports passing a pre-compiled filter for high-throughput scanning.
 * @param relativePath Vault-relative path, e.g. 'Notes/Topic/Doc.md' or 'index.md'
 * @param options Filter options or pre-compiled filter
 */
export function isFileIncluded(relativePath: string, options: FilterOptions | CompiledFilter): boolean {
	const lower = relativePath.toLowerCase();
	const isMd = lower.endsWith('.md');
	const isCanvas = lower.endsWith('.canvas');
	const includeCanvas = 'includeCanvas' in options ? Boolean(options.includeCanvas) : false;
	if (!isMd && !(isCanvas && includeCanvas)) {
		return false;
	}

	const normPath = pathKey(relativePath);
	if (!normPath) {
		return false;
	}

	const parts = normPath.split('/');
	const fileName = parts[parts.length - 1] ?? '';

	// Our own clean-export artifacts are never re-ingested (prevents a second
	// feedback loop for the "Export current note" command).
	if (isCleanExportArtifact(fileName)) {
		return false;
	}

	const compiled: CompiledFilter = 'scopeRootNorm' in options
		? (options as CompiledFilter)
		: compileFilter(options as FilterOptions);

	// 0. Only-path override (context commands) wins over everything else
	if (compiled.onlyPathNorm && normPath !== compiled.onlyPathNorm) {
		return false;
	}

	// 1. Check scope root if specified
	if (compiled.scopeRootNorm && compiled.scopeRootNorm.length > 0) {
		if (!normPath.startsWith(compiled.scopeRootNorm + '/') && normPath !== compiled.scopeRootNorm) {
			return false;
		}
	}

	// 2. Reserved output paths (previous export results) are never exported again
	for (const matcher of compiled.reservedMatchers) {
		if (matchesCompiledReserved(normPath, matcher)) {
			return false;
		}
	}

	// 3. Check excluded files (match against full path or just filename)
	if (compiled.excludedFilesSet.size > 0) {
		const lowerFileName = fileName.toLowerCase();
		const lowerNormPath = normPath.toLowerCase();
		if (compiled.excludedFilesSet.has(lowerFileName) || compiled.excludedFilesSet.has(lowerNormPath)) {
			return false;
		}
		for (const suffix of compiled.excludedFileSuffixes) {
			if (lowerNormPath.endsWith(suffix)) {
				return false;
			}
		}
	}

	// 4-6. Check hidden folders, excluded folders, and excluded prefixes in one pass
	const folderCount = parts.length - 1;
	if (folderCount > 0) {
		const hasExcludedFolders = compiled.excludedFoldersSet.size > 0;
		const hasExcludedPrefixes = compiled.excludedPrefixesNorm.length > 0;
		const lowerFolders: string[] | null = (hasExcludedFolders && compiled.excludedFolderPrefixes.length > 0)
			? []
			: null;

		for (let i = 0; i < folderCount; i++) {
			const part = parts[i] ?? '';
			if (part.startsWith('.')) {
				return false;
			}
			if (hasExcludedFolders || hasExcludedPrefixes) {
				const lowerPart = part.toLowerCase();
				if (hasExcludedFolders && compiled.excludedFoldersSet.has(lowerPart)) {
					return false;
				}
				if (hasExcludedPrefixes) {
					for (const lowPrefix of compiled.excludedPrefixesNorm) {
						if (lowerPart.startsWith(lowPrefix)) {
							return false;
						}
					}
				}
				if (lowerFolders) {
					lowerFolders.push(lowerPart);
				}
			}
		}

		if (lowerFolders) {
			const lowerParentFolder = lowerFolders.join('/');
			if (compiled.excludedFoldersSet.has(lowerParentFolder)) {
				return false;
			}
			for (const folderPrefix of compiled.excludedFolderPrefixes) {
				if (lowerParentFolder.startsWith(folderPrefix)) {
					return false;
				}
			}
		}
	}

	return true;
}

/**
 * Builds the list of output locations that must be protected from export,
 * from the current settings.
 *
 * Absolute locations (external output folder, absolute per-format paths) are
 * mapped back to a vault-relative path when they live inside the vault and a
 * `vaultBasePath` is provided; locations outside the vault need no protection.
 * Set `alreadyResolved` for per-run paths from `resolveOutputSettings` to avoid
 * re-rooting absolute split folders. The default accepts raw saved settings.
 */
export function reservedOutputPaths(settings: {
	notebooklmOutputPath: string;
	htmlOutputPath: string;
	markdownOutputPath: string;
	zipOutputPath: string;
	splitOutputFolder: string;
	outputExtension?: string;
	useExternalOutputFolder?: boolean;
	externalOutputFolder?: string;
}, options?: { vaultBasePath?: string | null; alreadyResolved?: boolean }): string[] {
	const external = {
		useExternalOutputFolder: settings.useExternalOutputFolder === true,
		externalOutputFolder: settings.externalOutputFolder ?? '',
	};
	const consolidated = options?.alreadyResolved
		? {
			notebooklmOutputPath: settings.notebooklmOutputPath,
			htmlOutputPath: settings.htmlOutputPath,
			markdownOutputPath: settings.markdownOutputPath,
		}
		: resolveConsolidatedExtensionPaths(settings);
	const vaultBasePath = options?.vaultBasePath?.trim() ?? '';
	const reserved: string[] = [];
	for (const candidate of [
		consolidated.notebooklmOutputPath,
		consolidated.htmlOutputPath,
		consolidated.markdownOutputPath,
		settings.zipOutputPath,
		settings.splitOutputFolder,
	]) {
		if (!candidate || candidate.trim().length === 0) continue;
		const resolved = options?.alreadyResolved ? candidate : resolveOutputPath(external, candidate);
		if (!isAbsoluteOutputPath(resolved)) {
			reserved.push(resolved);
			continue;
		}
		if (!vaultBasePath) continue;
		const relative = vaultRelativeOutputPath(resolved, vaultBasePath);
		if (relative) reserved.push(relative);
	}
	return reserved;
}
