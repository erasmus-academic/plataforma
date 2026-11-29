export type LogFields = Record<string, string | number | boolean | null>;

export type Logger = (
  level: "info" | "error",
  message: string,
  fields?: LogFields,
) => void;

/** Writes one JSON object per line. Callers must never pass personal data. */
export const log: Logger = (level, message, fields = {}) => {
  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    service: "worker",
    message,
    ...fields,
  });
  process.stdout.write(`${line}\n`);
};
