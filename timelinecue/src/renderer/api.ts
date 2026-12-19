// Nikita Visual Arts – nikitavisual.art
import type { AppApi } from '../shared/ipcTypes';

declare global {
  interface Window {
    api: AppApi;
  }
}

export const api: AppApi = window.api;
