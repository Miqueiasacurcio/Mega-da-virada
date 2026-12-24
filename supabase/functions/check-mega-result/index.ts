import { createClient } from 'npm:@supabase/supabase-js@2'

const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization) {
    return new Response('Unauthorized', { status: 401 })
  }

  const admin = createClient(supabaseUrl, serviceRoleKey)
  const body = await request.json().catch(() => ({}))
  const contest = Number(body.contest)
  if (!Number.isInteger(contest) || contest < 1) {
    return Response.json({ error: 'Informe um número de concurso válido.' }, { status: 400 })
  }

  const token = authorization.replace('Bearer ', '')
  const { data: authData, error: authError } = await admin.auth.getUser(token)
  if (authError || !authData.user) {
    return new Response('Unauthorized', { status: 401 })
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('role')
    .eq('id', authData.user.id)
    .maybeSingle()

  if (profile?.role !== 'admin') {
    return new Response('Forbidden', { status: 403 })
  }

  const response = await fetch(
    `https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/${contest}`,
    { headers: { Accept: 'application/json' } },
  )
  if (!response.ok) {
    return Response.json({ error: 'Resultado oficial indisponível.' }, { status: 502 })
  }

  const official = await response.json()
  const numbers = official.listaDezenas?.map((n: string) => Number(n))
  if (!Array.isArray(numbers) || numbers.length !== 6 ||
      new Set(numbers).size !== 6 ||
      numbers.some((n: number) => !Number.isInteger(n) || n < 1 || n > 60)) {
    return Response.json({ error: 'Resposta oficial incompleta ou inválida.' }, { status: 502 })
  }

  const { data: existing } = await admin
    .from('lottery_results')
    .select('id,status,numbers')
    .eq('draw_name', `Mega-Sena ${contest}`)
    .maybeSingle()

  if (existing?.status === 'published') {
    if (JSON.stringify(existing.numbers) !== JSON.stringify(numbers)) {
      return Response.json({ error: 'Resultado publicado não pode ser substituído.' }, { status: 409 })
    }
    return Response.json({ unchanged: true, id: existing.id })
  }

  const payload = {
    draw_name: `Mega-Sena ${contest}`,
    draw_date: null,
    numbers,
    source: 'CAIXA ECONÔMICA FEDERAL',
    source_url: `https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/${contest}`,
    fetched_at: new Date().toISOString(),
    status: 'pending',
  }

  const { data, error } = existing
    ? await admin.from('lottery_results').update(payload).eq('id', existing.id).select().single()
    : await admin.from('lottery_results').insert(payload).select().single()

  if (error) {
    return Response.json({ error: error.message }, { status: 500 })
  }
  return Response.json({ result: data })
})
