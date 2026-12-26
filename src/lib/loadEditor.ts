export type Editor = typeof import('../editor');

/** Load the editor part of the app (src/editor.ts). Asking again after a failure tries again. */
export const loadEditor = (): Promise<Editor> => import('../editor');
