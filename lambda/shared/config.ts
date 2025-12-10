import { readFileSync } from 'fs';
import { join } from 'path';
import { ProductConfig } from './types';

let cachedConfig: ProductConfig | null = null;

export function loadProductConfig(): ProductConfig {
  if (cachedConfig) {
    return cachedConfig;
  }

  const configPath = join(__dirname, '../../config/products.json');
  const configData = readFileSync(configPath, 'utf-8');
  cachedConfig = JSON.parse(configData);
  return cachedConfig!;
}

export function getVariantConfig(productId: number, variantId: number) {
  const config = loadProductConfig();

  for (const [productKey, product] of Object.entries(config.products)) {
    if (product.product_id === productId) {
      for (const [variantKey, variant] of Object.entries(product.variants)) {
        if (variant.variant_id === variantId) {
          return {
            productKey,
            variantKey,
            product,
            variant,
          };
        }
      }
    }
  }

  return null;
}
