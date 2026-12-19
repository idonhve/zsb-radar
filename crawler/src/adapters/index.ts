import type { Adapter, TemplateName } from './types.js'
import { eeaAdapter } from './eea.js'
import { bodaAdapter } from './boda.js'
import { sudyAdapter } from './sudy.js'
import { gkdAdapter } from './gkd.js'
import { hualiAdapter } from './huali.js'
import { gzhsAdapter } from './gzhs.js'

const ADAPTERS: Partial<Record<TemplateName, Adapter>> = {
  eea: eeaAdapter,
  boda: bodaAdapter,
  sudy: sudyAdapter,
  gkd: gkdAdapter,
  huali: hualiAdapter,
  gzhs: gzhsAdapter,
}

export function getAdapter(template: TemplateName): Adapter {
  const adapter = ADAPTERS[template]
  if (!adapter) throw new Error(`模板 ${template} 尚未实现`)
  return adapter
}
