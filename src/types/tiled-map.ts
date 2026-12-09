export interface TiledMapData {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  tilesets: Array<{
    name: string;
    firstgid: number;
    tilewidth: number;
    tileheight: number;
    margin?: number;
    spacing?: number;
    image?: string;
  }>;
  layers: Array<{
    name: string;
    type: string;
    visible?: boolean;
    objects?: Array<{ name?: string; x?: number; y?: number }>;
  }>;
}
