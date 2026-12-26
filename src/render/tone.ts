import * as THREE from 'three';

/** Brightness of a view. Colour strength is the same everywhere. */
export interface Grade {
  exposure: number;
}

/**
 * The game's look in two library patches, applied once before any shader is built:
 * bright, clean colours that ease into white, and shadows read with a single filtered lookup.
 */
export function installLook(): void {
  const { ShaderChunk } = THREE;
  ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    /* glsl */ `vec3 CustomToneMapping( vec3 color ) {
      color *= toneMappingExposure;
      color = max( mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, 1.05 ), 0.0 );
      vec3 over = max( color - 0.6, 0.0 );
      return min( color, 0.6 ) + 0.4 * ( 1.0 - exp( -over * 2.5 ) );
    }`,
  );
  const chunk = ShaderChunk.shadowmap_pars_fragment;
  const from = chunk.indexOf('// Hardware PCF with LinearFilter');
  const to = chunk.indexOf(') * 0.2;', from);
  if (from > 0 && to > 0) ShaderChunk.shadowmap_pars_fragment = `${chunk.slice(0, from)}shadow = texture( shadowMap, shadowCoord.xyz );${chunk.slice(to + 8)}`;
}
