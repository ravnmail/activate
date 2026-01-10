import config from '../config/products'

export function getVariantConfig(productId: number, variantId: number) {
  for (const [productKey, product] of Object.entries(config.products)) {
    if (product.product_id === productId) {
      for (const [variantKey, variant] of Object.entries(product.variants)) {
        if (variant.variant_id === variantId) {
          return {
            productKey,
            variantKey,
            product,
            variant,
          }
        }
      }
    }
  }

  return null
}

export { config }
