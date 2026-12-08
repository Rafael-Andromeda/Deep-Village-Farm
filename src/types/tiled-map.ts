export interface TiledMapData {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  tilesets: Array<{ name: string; image?: string }>;
  layers: Array<{
    name: string;
    type: string;
    objects?: Array<{ name?: string; x?: number; y?: number }>;
  }>;
}
