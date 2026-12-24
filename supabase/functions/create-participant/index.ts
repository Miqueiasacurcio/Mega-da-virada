import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Configuração segura do Supabase indisponível.' }, 500)
  }

  const authorization = request.headers.get('Authorization')
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) {
    return jsonResponse({ error: 'Sessão ausente. Entre novamente.' }, 401)
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: authData, error: authError } = await admin.auth.getUser(token)
  if (authError || !authData.user) {
    return jsonResponse({ error: 'Sessão inválida ou expirada.' }, 401)
  }

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('role, active')
    .eq('id', authData.user.id)
    .maybeSingle()

  if (profileError) {
    return jsonResponse({ error: `Não foi possível validar o administrador: ${profileError.message}` }, 500)
  }
  if (profile?.role !== 'admin' || !profile.active) {
    return jsonResponse({ error: 'Somente administradores ativos podem cadastrar participantes.' }, 403)
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return jsonResponse({ error: 'O corpo da solicitação não contém JSON válido.' }, 400)
  }

  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const shareValue = body.shareValue
  const paymentStatus = body.paymentStatus

  if (fullName.length < 2 || fullName.length > 120) {
    return jsonResponse({ error: 'Informe um nome entre 2 e 120 caracteres.' }, 400)
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return jsonResponse({ error: 'Informe um endereço de e-mail válido.' }, 400)
  }
  if (password.length < 8 || password.length > 72) {
    return jsonResponse({ error: 'A senha inicial precisa ter entre 8 e 72 caracteres.' }, 400)
  }
  if (!Number.isInteger(shareValue) || Number(shareValue) < 1 || Number(shareValue) > 100000000) {
    return jsonResponse({ error: 'O valor da cota informado é inválido.' }, 400)
  }
  if (paymentStatus !== 'pending' && paymentStatus !== 'paid') {
    return jsonResponse({ error: 'Selecione uma situação de pagamento válida.' }, 400)
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  })
  if (createError || !created.user) {
    return jsonResponse({ error: createError?.message ?? 'Não foi possível criar a conta.' }, 400)
  }

  let participantId: string | null = null
  const cleanup = async () => {
    const cleanupErrors: string[] = []
    if (participantId) {
      const { error } = await admin.from('participants').delete().eq('id', participantId)
      if (error) cleanupErrors.push(`participant: ${error.message}`)
    }
    const { error: deleteUserError } = await admin.auth.admin.deleteUser(created.user.id)
    if (deleteUserError) cleanupErrors.push(`auth user: ${deleteUserError.message}`)
    return cleanupErrors
  }

  const { error: updateProfileError } = await admin.from('profiles').upsert({
    id: created.user.id,
    role: 'participant',
    full_name: fullName,
    active: true,
  })
  if (updateProfileError) {
    const cleanupErrors = await cleanup()
    return jsonResponse({
      error: `A conta foi criada, mas o perfil não pôde ser salvo: ${updateProfileError.message}`,
      cleanupErrors,
    }, 500)
  }

  const { data: participant, error: participantError } = await admin
    .from('participants')
    .insert({
      user_id: created.user.id,
      full_name: fullName,
      email,
      payment_status: paymentStatus,
      share_value: shareValue,
    })
    .select('id')
    .single()

  if (participantError || !participant) {
    const cleanupErrors = await cleanup()
    return jsonResponse({
      error: `Não foi possível salvar o participante: ${participantError?.message ?? 'registro não retornado'}`,
      cleanupErrors,
    }, 500)
  }
  participantId = participant.id

  if (paymentStatus === 'paid') {
    const { error: paymentError } = await admin.from('payments').insert({
      participant_id: participant.id,
      amount: shareValue,
      status: 'paid',
      recorded_by: authData.user.id,
    })
    if (paymentError) {
      const cleanupErrors = await cleanup()
      return jsonResponse({ error: `Participante não foi concluído: ${paymentError.message}`, cleanupErrors }, 500)
    }
  }

  const { error: auditError } = await admin.from('audit_logs').insert({
    actor_id: authData.user.id,
    action: 'create_participant',
    entity: 'participants',
    entity_id: participant.id,
    metadata: { email, payment_status: paymentStatus, share_value: shareValue },
  })
  if (auditError) {
    const cleanupErrors = await cleanup()
    return jsonResponse({ error: `Não foi possível registrar a operação administrativa: ${auditError.message}`, cleanupErrors }, 500)
  }

  return jsonResponse({ participantId: participant.id, userId: created.user.id })
})
