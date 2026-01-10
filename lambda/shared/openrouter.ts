import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm'
import type { OpenRouterCreateKey, OpenRouterKey } from './types'

const ssmClient = new SSMClient({ region: process.env.AWS_REGION || 'eu-west-1' })

let cachedApiKey: string | null = null

async function getProvisioningApiKey(): Promise<string> {
  if (cachedApiKey) {
    return cachedApiKey
  }

  const result = await ssmClient.send(
    new GetParameterCommand({
      Name: process.env.OPENROUTER_API_KEY_PARAM!,
      WithDecryption: true,
    })
  )

  cachedApiKey = result.Parameter?.Value || ''
  return cachedApiKey
}

async function makeRequest<T>(path: string, method: string = 'GET', body?: any): Promise<T> {
  const apiKey = await getProvisioningApiKey()
  const url = `https://openrouter.ai/api/v1${path}`

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`OpenRouter API error: ${response.status} ${errorText}`)
  }

  return response.json()
}

export async function createApiKey(name: string, limitUsd: number, expiresAt: Date): Promise<OpenRouterCreateKey> {
  const result = await makeRequest<{ data: OpenRouterKey; key: string }>('/keys', 'POST', {
    name,
    limit: limitUsd,
    expires_at: expiresAt.toISOString(),
  })

  return { ...result.data, token: result.key }
}

export async function getApiKey(keyHash: string): Promise<OpenRouterKey> {
  const result = await makeRequest<{ data: OpenRouterKey }>(`/keys/${keyHash}`, 'GET')
  return result.data
}

export async function deleteApiKey(keyHash: string): Promise<void> {
  await makeRequest(`/keys/${keyHash}`, 'DELETE')
}
