/** Regions on the map. Only the starter world has playable locations. */
export interface WorldRegion {
  id: string;
  name: string;
  expedition: string;
  teaser: string;
  playable: boolean;
  /** Position on the map table. */
  at: [number, number];
}

export const WORLDS: WorldRegion[] = [
  { id: 'withering-forest', name: 'The Withering Forest', expedition: 'Starter world', teaser: 'Four connected places, four different problems.', playable: true, at: [0, 0] },
  { id: 'rainforest', name: 'Tropical Rainforests', expedition: 'Rainforest Expedition', teaser: 'What happens to the ground when the canopy opens?', playable: false, at: [-15.6, -6.4] },
  { id: 'desert', name: 'Desert Ecosystems', expedition: 'Desert Mysteries', teaser: 'Plants that wait years for one day of rain.', playable: false, at: [15.6, -6] },
  { id: 'coast', name: 'Coastal and Mangrove Habitats', expedition: 'The Coastal Frontier', teaser: 'Forests that stand in the sea.', playable: false, at: [14.2, 7.4] },
  { id: 'mountain', name: 'Mountain Ecosystems', expedition: 'The Mountain Wilds', teaser: 'Species with nowhere higher to go.', playable: false, at: [0.5, -13.2] },
  { id: 'endangered', name: 'Endangered Plant Habitats', expedition: 'Endangered Habitats', teaser: 'Some of these plants grow in only one place.', playable: false, at: [-14, 7.6] },
];
