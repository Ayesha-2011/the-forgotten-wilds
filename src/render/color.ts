import * as THREE from 'three';
import type { Rgb } from '../core/color';

/** A CSS colour in the linear light the scenes are drawn in. */
export const rgb = (hex: string): Rgb => new THREE.Color(hex).toArray() as Rgb;
