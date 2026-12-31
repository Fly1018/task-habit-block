/**
 * Svelte 5 rune-backed props object shared between an imperative host and a
 * mounted component. Mutating fields on the returned proxy updates the
 * component without remounting it.
 */
export function createReactiveProps<T extends object>(initial: T): T {
    let state = $state(initial);
    return state as T;
}
