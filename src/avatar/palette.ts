import type { AvatarConfig } from '../config/player';

export const SKIN = ['#f3d3bd', '#e3b28f', '#cf9670', '#b0764f', '#8b5736', '#5f3a25'];
export const HAIR = ['#1b1512', '#3d2618', '#6d4427', '#a9743c', '#8f3a22', '#a8a39b'];
export const OUTFIT = ['#75785a', '#96805a', '#5a7580', '#96604a', '#75747c', '#a39a72'];
export const ACCENT = ['#d08a35', '#b5513a', '#4f8a86', '#d6c9a4', '#7a5a86', '#8fa35a'];

export const CHOICES: { key: keyof AvatarConfig; label: string; options: { value: string; label: string }[] }[] = [
  { key: 'build', label: 'Build', options: [{ value: 'slim', label: 'Slim' }, { value: 'medium', label: 'Medium' }, { value: 'broad', label: 'Broad' }] },
  { key: 'hair', label: 'Hair', options: [{ value: 'short', label: 'Short' }, { value: 'bob', label: 'Bob' }, { value: 'bun', label: 'Bun' }, { value: 'curly', label: 'Curly' }, { value: 'headscarf', label: 'Headscarf' }] },
  { key: 'outfit', label: 'Clothing', options: [{ value: 'field-jacket', label: 'Field jacket' }, { value: 'parka', label: 'Parka' }, { value: 'vest', label: 'Vest and shirt' }] },
  { key: 'hat', label: 'Hat', options: [{ value: 'none', label: 'None' }, { value: 'ranger', label: 'Brimmed' }, { value: 'beanie', label: 'Beanie' }] },
  { key: 'pack', label: 'Pack', options: [{ value: 'expedition', label: 'Expedition' }, { value: 'satchel', label: 'Satchel' }, { value: 'sample-case', label: 'Sample case' }] },
];

export const SWATCHES: { key: 'skin' | 'hairColor' | 'outfitColor' | 'accentColor'; label: string; colors: string[]; names: string[] }[] = [
  { key: 'skin', label: 'Skin', colors: SKIN, names: ['Porcelain', 'Sand', 'Honey', 'Almond', 'Umber', 'Deep brown'] },
  { key: 'hairColor', label: 'Hair colour', colors: HAIR, names: ['Black', 'Dark brown', 'Chestnut', 'Fair', 'Auburn', 'Silver'] },
  { key: 'outfitColor', label: 'Clothing colour', colors: OUTFIT, names: ['Moss', 'Khaki', 'River blue', 'Rust', 'Slate', 'Lichen'] },
  { key: 'accentColor', label: 'Accent colour', colors: ACCENT, names: ['Amber', 'Brick', 'Teal', 'Oat', 'Heather', 'Fern'] },
];
