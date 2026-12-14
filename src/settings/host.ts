/**
 * Shared host contract exposed by VaultExporterSettingsTab to modular tab
 * renderers under src/settings/tabs/ (modeled after trello-vault-sync).
 */

import type { App, Setting } from 'obsidian';
import type VaultExporterPlugin from '../main';
import type { ExporterSettings } from '../core/types';

export type BooleanSettingKey = Exclude<
	{ [K in keyof ExporterSettings]: ExporterSettings[K] extends boolean ? K : never }[keyof ExporterSettings],
	undefined
>;

export type StringListSettingKey = 'excludedFolders' | 'excludedFiles' | 'excludedPrefixes' | 'ignoredProperties';

export interface SettingsTabHost {
	readonly app: App;
	readonly plugin: VaultExporterPlugin;
	saveNow(): Promise<void>;
	scheduleSave(): void;
	display(): void;
	createCard(parent: HTMLElement, title: string, desc?: string): HTMLElement;
	createSetting(containerEl: HTMLElement, title: string, desc?: string): { row: HTMLElement; setting: Setting };
	decorateSettingRow(row: HTMLElement, title: string, desc: string): void;
	track(row: HTMLElement, setting: Setting, key: keyof ExporterSettings): Setting;
	group(root: HTMLElement, active: boolean): HTMLElement;
	groupHint(root: HTMLElement, holder: HTMLElement, conditionText: string): void;
	renderToggleSetting(
		containerEl: HTMLElement,
		title: string,
		desc: string,
		key: BooleanSettingKey,
		rerenderOnChange?: boolean
	): void;
	renderStringListSetting(
		containerEl: HTMLElement,
		title: string,
		desc: string,
		items: string[],
		settingKey: StringListSettingKey,
		getCandidates?: () => string[],
		onSave?: (items: string[]) => Promise<void>,
		showQuickPills?: boolean
	): void;
	refreshLiveIndicators(): void;
	updateHeaderBadges(): void;
	updateSplitPreview(): void;
	updateExtensionPreview(): void;
	updateHtmlPreview(): void;
	pickExternalOutputFolder(): Promise<string | null>;
	describeExternalFolder(): string;
	refreshExternalFolderDescription(setting: Setting): void;
	setExtPreviewEl(el: HTMLElement | null): void;
	setSplitPreviewEl(el: HTMLElement | null): void;
}
