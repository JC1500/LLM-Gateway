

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

export function isAlias(id: string): boolean {
  return id.includes(":batch") || id.includes("~latest");
}
