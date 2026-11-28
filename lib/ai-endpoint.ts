import { lookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { Readable } from 'node:stream'

const providerOrigins = [
  'https://dashscope.aliyuncs.com', 'https://dashscope-intl.aliyuncs.com',
  'https://dashscope-us.aliyuncs.com', 'https://api.openai.com', 'https://api.deepseek.com'
]

const restricted = new BlockList()
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]
] as const) restricted.addSubnet(address, bits, 'ipv4')
for (const [address, bits] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]
] as const) restricted.addSubnet(address, bits, 'ipv6')

const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')

export class AiEndpointError extends Error {
  constructor() {
    super('模型接口未获授权或解析到受限地址。')
    this.name = 'AiEndpointError'
  }
}

export function isPublicAiAddress(address: string) {
  const family = isIP(address)
  return family === 4
    ? !restricted.check(address, 'ipv4')
    : family === 6 && globalV6.check(address, 'ipv6') && !restricted.check(address, 'ipv6')
}

export function checkAiEndpoint(value: string) {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new AiEndpointError()
  }
  if (url.username || url.password || url.search || url.hash) throw new AiEndpointError()
  const localTest = process.env.NODE_ENV !== 'production' &&
    Boolean(process.env.NODE_TEST_CONTEXT || process.env.AI_GATEWAY_LOCAL_TEST === '1') &&
    url.protocol === 'http:' && url.hostname === '127.0.0.1'
  if (localTest) return url
  const allowed = [...providerOrigins, ...(process.env.AI_ALLOWED_ENDPOINT_ORIGINS ?? '').split(',').map((origin) => origin.trim())]
  if (url.protocol !== 'https:' || !allowed.includes(url.origin) ||
    !url.hostname.includes('.') || /\.(local|internal|localhost)\.?$/i.test(url.hostname) ||
    isIP(url.hostname.replace(/^\[|\]$/g, ''))) {
    throw new AiEndpointError()
  }
  return url
}

export async function resolveAiEndpoint(value: string, resolve: typeof lookup = lookup) {
  const url = checkAiEndpoint(value)
  if (url.protocol === 'http:') return { url, address: '127.0.0.1', family: 4 }
  const addresses = await resolve(url.hostname, { all: true, verbatim: true })
  if (!addresses.length || addresses.some(({ address }) => !isPublicAiAddress(address))) throw new AiEndpointError()
  return { url, ...addresses[0] }
}

let unitTestTransport: typeof fetch | undefined

export function setAiTestTransport(transport: typeof fetch) {
  if (!process.env.NODE_TEST_CONTEXT || process.env.NODE_ENV === 'production') throw new Error('Test transport is unavailable')
  unitTestTransport = transport
  return () => { unitTestTransport = undefined }
}

export async function postAiEndpoint(
  value: string, payload: string, apiKey: string, clientRequestId: string, signal: AbortSignal, onDispatch: () => void
): Promise<Response> {
  signal.throwIfAborted()
  if (unitTestTransport) {
    onDispatch()
    return unitTestTransport(value, {
      method: 'POST', body: payload, redirect: 'error', signal,
      headers: { 'Content-Type': 'application/json', 'X-Client-Request-Id': clientRequestId, Authorization: `Bearer ${apiKey}` }
    })
  }
  let abort: () => void = () => {}
  const cancelled = new Promise<never>((_resolve, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
  })
  const { url, address, family } = await Promise.race([resolveAiEndpoint(value), cancelled])
    .finally(() => signal.removeEventListener('abort', abort))
  signal.throwIfAborted()
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest
  return new Promise((resolve, reject) => {
    onDispatch()
    // Keep the original TLS name and Host header, but connect only to the verified address.
    const outgoing = send(url, {
      method: 'POST',
      agent: false,
      ...(url.protocol === 'https:' ? { rejectUnauthorized: true } : {}),
      lookup: (_hostname, options, done) => {
        if (options.all) done(null, [{ address, family }])
        else done(null, address, family)
      },
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        'X-Client-Request-Id': clientRequestId,
        Authorization: `Bearer ${apiKey}`
      },
      signal
    }, (incoming) => {
      const status = incoming.statusCode ?? 502
      const headers = new Headers()
      for (const [name, header] of Object.entries(incoming.headers)) {
        if (typeof header === 'string') headers.set(name, header)
      }
      if ((status >= 300 && status < 400) || status === 204 || status === 205) {
        incoming.destroy()
        resolve(new Response(null, { status, headers }))
        return
      }
      resolve(new Response(Readable.toWeb(incoming) as unknown as ReadableStream<Uint8Array>, { status, headers }))
    })
    outgoing.on('error', reject)
    outgoing.end(payload)
  })
}
