import type { ProductConfig } from '../shared/types'

export default {
  store_id: 37188,
  trial: {
    enabled: false,
    credits_usd: 2,
    duration_days: 30,
    ai_mode: 'saas',
  },
  products: {
    byok_license: {
      product_id: 725013,
      ai_mode: 'byok',
      variants: {
        lifetime: {
          variant_id: 1141153,
          duration: 'lifetime',
        },
        yearly: {
          variant_id: 1141164,
          duration: 'yearly',
        },
      },
    },
    ai_subscription: {
      product_id: 697533,
      ai_mode: 'saas',
      variants: {
        starter_monthly: {
          variant_id: 1097689,
          credits_usd: 6,
          duration: 'monthly',
        },
        pro_monthly: {
          variant_id: 1141111,
          credits_usd: 12,
          duration: 'monthly',
        },
        starter_yearly: {
          variant_id: 1141112,
          credits_usd: 6,
          duration: 'monthly',
        },
        pro_yearly: {
          variant_id: 1141114,
          credits_usd: 12,
          duration: 'monthly',
        },
      },
    },
    team_starter_plan: {
      product_id: 725023,
      ai_mode: 'saas',
      variants: {
        monthly: {
          variant_id: 1141167,
          credits_usd: 35,
          seats: 5,
          duration: 'monthly',
        },
        yearly: {
          variant_id: 1141170,
          credits_usd: 35,
          seats: 5,
          duration: 'monthly',
        },
      },
    },
  },
} as ProductConfig
