/// <reference types="vite/client" />
/** De onde vêm as salas: do servidor, de navegador para navegador, ou só treino. */
declare const __NET__: 'server' | 'peer' | 'none';
/** Número da versão, código da build e data, para mostrar na tela. */
declare const __VERSION__: string;
