import { assertHttpUrl, InvalidSourceUrlError } from "@ea/sources";

export function publicSourceLink(url: string | null) {
  if (url === null) return null;
  try {
    assertHttpUrl(url);
    return url;
  } catch (error) {
    if (error instanceof InvalidSourceUrlError) return null;
    throw error;
  }
}
