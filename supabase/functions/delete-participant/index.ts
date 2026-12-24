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
    return jsonResponse({ error: 'Somente administradores ativos podem excluir participantes.' }, 403)
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return jsonResponse({ error: 'O corpo da solicitação não contém JSON válido.' }, 400)
  }

  const participantId = typeof body.participantId === 'string' ? body.participantId : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(participantId)) {
    return jsonResponse({ error: 'Identificador de participante inválido.' }, 400)
  }

  const { data: participant, error: participantError } = await admin
    .from('participants')
    .select('user_id')
    .eq('id', participantId)
    .maybeSingle()
  if (participantError) {
    return jsonResponse({ error: `Não foi possível localizar o participante: ${participantError.message}` }, 500)
  }
  if (!participant) {
    return jsonResponse({ error: 'Participante não encontrado.' }, 404)
  }

  if (participant.user_id) {
    const { data: participantProfile, error: participantProfileError } = await admin
      .from('profiles')
      .select('role')
      .eq('id', participant.user_id)
      .maybeSingle()
    if (participantProfileError) {
      return jsonResponse({ error: `Não foi possível validar a conta do participante: ${participantProfileError.message}` }, 500)
    }
    if (participantProfile?.role !== 'participant') {
      return jsonResponse({ error: 'Não é permitido excluir a conta de um administrador como participante.' }, 403)
    }

    const { error: authDeleteError } = await admin.auth.admin.deleteUser(participant.user_id)
    if (authDeleteError) {
      return jsonResponse({ error: `Não foi possível excluir a conta de login: ${authDeleteError.message}` }, 500)
    }
  }

  const { error: deleteError } = await admin.rpc('delete_participant_records', {
    p_participant_id: participantId,
    p_actor_id: authData.user.id,
  })
  if (deleteError) {
    const errorMessage = participant.user_id
      ? `O login já foi removido, mas não foi possível concluir a exclusão dos jogos e do cadastro: ${deleteError.message}. Tente novamente.`
      : `Não foi possível excluir os jogos e o cadastro: ${deleteError.message}`
    return jsonResponse({
      error: errorMessage,
    }, 500)
  }

  return jsonResponse({ success: true })
})
