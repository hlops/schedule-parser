/**
 * Типы кастомных элементов для svelte-check и редактора.
 * Без них Svelte не знает про <wired-*> и <mwc-icon> и подсвечивает их
 * как неизвестные теги.
 * Свойства описаны по docs/ в пакете wired-elements.
 */
import type { SvelteHTMLElements as Base } from 'svelte/elements';

type WithElevation = {
  elevation?: number;
}

declare module 'svelte/elements' {
	export interface SvelteHTMLElements {
		'wired-card': Base['div'] & WithElevation & {
			fill?: string;
		};
		'wired-divider': Base['div'] & WithElevation;
		'wired-item': Base['div'] & {
			name?: string;
			selected?: boolean;
			value?: string;
		};
    'wired-button': Base['button'] & WithElevation;
    'wired-combo': Base['select'] & WithElevation & {
      selected?: string;
      onselected?: (e: CustomEvent<{ selected: string }>) => void;
    };
    'wired-icon-button': Base['div'] & WithElevation;
    'wired-image': Base['img'] & WithElevation;
    'wired-search-input': Base['input'] & WithElevation;
		'mwc-icon': Base['div'];
	}
}
