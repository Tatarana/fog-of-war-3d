/**
 * Formatos da API HTTP, compartilhados entre o front e o Worker. Portados do `fog-of-war-cloud`; convites e
 * membros entram na etapa 4, com o notebook de jogador.
 */

export type Papel = 'dono' | 'mestre' | 'jogador';

export interface Usuario {
  id: string;
  email: string;
  nome: string;
  avatarUrl: string | null;
}

export interface CampanhaResumo {
  id: string;
  nome: string;
  papel: Papel;
}

/** GET /api/eu */
export interface RespostaEu {
  usuario: Usuario;
  campanhas: CampanhaResumo[];
  /** E-mail em ADMIN_EMAILS: pode criar campanhas (e vira dono delas). */
  podeCriarCampanha: boolean;
}

/** GET /api/auth/dev: usuários do login de desenvolvimento (só no ambiente local). */
export interface UsuarioDev {
  email: string;
  nome: string;
}

export interface Erro {
  erro: string;
}
