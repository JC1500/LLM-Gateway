import type { CatalogModel } from "../../services/catalog.service.js";

export function isAlias(id: string): boolean {
  return id.includes(":batch") || id.includes("~latest")||id.includes('-latest');
}


export function isEligible(model: CatalogModel): boolean {
  return (
    model.contextLength !== null &&
    model.contextLength > 0 &&
    model.inputModalities.length > 0 &&
    model.priceInput !== null &&
    model.priceOutput !== null
  );
}

export function getTier(model: CatalogModel,):"cheap"|"smart"|null {
  if (!isEligible(model)) return null;
  return model.priceInput === 0n && model.priceOutput === 0n ? "cheap":"smart";
}



export function filterModels(
  models: CatalogModel[],
): CatalogModel[] {
  const seen = new Set<string>();
  return models.filter((model) => {
    if (isAlias(model.id)) return false;
    const key=JSON.stringify({
      id:model.id,
      provider:model.primaryProvider,
      infProvider:model.InfProvider,
    })
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
