export type WidgetAdapter =
  | 'aria-radiogroup'
  | 'aria-checkbox'
  | 'aria-checkbox-group'
  | 'aria-listbox'
  | 'generic-combobox'
  | 'contenteditable'
  | 'select2'
  | 'zoho-dropdown'
  | 'zoho-autocomplete'
  | 'zoho-skills';

export interface DiscoveredWidget {
  element: Element;
  targets: Element[];
  tag: string;
  type: string;
  role?: string;
  label: string;
  labelSource:
    | 'aria-labelledby'
    | 'aria-label'
    | 'label-for'
    | 'wrapping-label'
    | 'legend'
    | 'placeholder'
    | 'attribute'
    | 'none';
  name: string;
  id: string;
  required: boolean;
  multiple?: boolean;
  options?: string[];
  existingValue: boolean;
  currentValue?: string;
  isCustomWidget?: boolean;
  adapter?: WidgetAdapter;
  formIndex: number;
}

// Keep persisted adapter identifiers at the widget boundary.
export function acceptsTokenList(adapter?: WidgetAdapter) {
  return adapter === 'zoho-skills';
}
export function requiresLoadedOptions(adapter?: WidgetAdapter) {
  return adapter === 'zoho-dropdown' || adapter === 'select2';
}
