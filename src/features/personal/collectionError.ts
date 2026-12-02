import type { MessageKey } from "../../i18n";

const collectionErrors = new Map<string, MessageKey>([
  ["personal_not_found", "personalCollectionMissing"],
  ["personal_invalid_name", "personalCollectionInvalidName"],
  ["personal_builtin", "personalCollectionBuiltin"],
]);

export function collectionErrorMessage(error: unknown, fallback: MessageKey) {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  return typeof code === "string" ? collectionErrors.get(code) ?? fallback : fallback;
}
