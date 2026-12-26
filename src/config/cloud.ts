// Addresses of the optional cloud services, set when the site is built. Unset = the feature is hidden.
// Kept apart from the code that uses them, so the home page can word its privacy note without loading that code.
const clean = (url: string | undefined) => url?.replace(/\/+$/, '') ?? '';

export const CLOUD_OUTFIT_URL = clean(import.meta.env.VITE_CLOUD_OUTFIT_URL as string | undefined);
export const CLOUD_ENHANCE_URL = clean(import.meta.env.VITE_CLOUD_ENHANCE_URL as string | undefined);

/** True when this site was built with a cloud outfit service. */
export const cloudOutfitConfigured = () => CLOUD_OUTFIT_URL !== '';
/** True when this site was built with an AI enhance service. */
export const aiEnhanceConfigured = () => CLOUD_ENHANCE_URL !== '';
