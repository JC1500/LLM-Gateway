export function toMicroDollarsPerMillion(price: string): bigint {
  // Exact decimal arithmetic: price * 10^12.
  if (!/^\d+(\.\d+)?$/.test(price)) {
    throw new Error(`Invalid or unsupported price: ${price}`);
  }

  const [whole, fraction = ""] = price.split(".");
  const digits = `${whole}${fraction}`.replace(/^0+(?=\d)/, "");
  const numerator = BigInt(digits || "0") * 1_000_000_000_000n;
  const denominator = 10n ** BigInt(fraction.length);

  if (numerator % denominator !== 0n) {
    throw new Error(
      `Price has precision below one micro-dollar per million: ${price}`,
    );
  }

  return numerator / denominator;
}

export function validPrice(value: unknown): value is string {
  return (
    typeof value === "string" && /^\d+(\.\d+)?$/.test(value) && value !== "-1"
  );
}

export function mapPrice(value: string | null | undefined): bigint | null {
  if (!validPrice(value)) return null;
  try {
    return toMicroDollarsPerMillion(value);
  } catch {
    return null; //a price with precision below database's supported precision also becomes null. This avoids failing the entire catalog because of one problematic price.
  }
}

