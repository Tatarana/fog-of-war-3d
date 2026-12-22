/** Importar direto do fog-of-war (cloud): o que o Worker do 3D devolve ao Modo DM. */

export interface MapaDoFow {
  id: string;
  nome: string;
  atualizadoEm: number;
}

export interface CampanhaDoFow {
  id: string;
  nome: string;
  papel: 'dono' | 'mestre';
  mapas: MapaDoFow[];
}
