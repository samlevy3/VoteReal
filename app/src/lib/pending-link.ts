/** The page a new visitor was trying to open when they landed on the welcome screen instead. */
let pending: string | null = null;
export const setPendingLink = (path: string | null) => {
  pending = path;
};
export const pendingLink = () => pending;
