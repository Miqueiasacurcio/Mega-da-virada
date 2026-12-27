import { useCallback, useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  ArrowRight, BadgeCheck, ChevronRight,
  CircleHelp, Clock3, LayoutDashboard, LogOut, Menu, ReceiptText,
  Settings, ShieldCheck, TicketCheck, Trophy, Trash2, UserRound, Users, WalletCards, X
} from 'lucide-react'
import { supabase } from './supabaseClient'

type View = 'home' | 'login' | 'participant' | 'participant-games' | 'participant-directory' | 'admin' | 'admin-participants' | 'admin-games' | 'admin-settings' | 'result'
type UserRole = 'admin' | 'participant'

const DRAW_DATE = '2027-01-01T11:00:00-03:00'
const DEFAULT_WHATSAPP_URL = 'https://chat.whatsapp.com/FR3t5syrSdc0LFA2HB7Kkq?s=cl&p=a&iam=2'

type BolaoSettings = {
  drawDate: string
  whatsappUrl: string
  shareValue: number
}

const DEFAULT_SETTINGS: BolaoSettings = {
  drawDate: DRAW_DATE,
  whatsappUrl: DEFAULT_WHATSAPP_URL,
  shareValue: 10000,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function getFunctionErrorMessage(error: Error) {
  if ('context' in error && error.context instanceof Response) {
    const response = error.context
    const body: unknown = await response.clone().json().catch(() => null)
    if (isRecord(body)) {
      if (typeof body.error === 'string') return body.error
      if (typeof body.message === 'string') return body.message
    }
    return `HTTP ${response.status}: ${error.message}`
  }
  return error.message
}

function useBolaoSettings() {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!supabase) return
    let active = true
    void supabase.from('settings').select('key, value').in('key', ['draw', 'bolao'])
      .then(({ data, error: queryError }) => {
        if (!active) return
        if (queryError) {
          setError(`Não foi possível carregar as configurações: ${queryError.message}`)
          return
        }

        const drawRow = data?.find(row => row.key === 'draw')
        const bolaoRow = data?.find(row => row.key === 'bolao')
        const draw = isRecord(drawRow?.value) ? drawRow.value : {}
        const bolao = isRecord(bolaoRow?.value) ? bolaoRow.value : {}
        setSettings({
          drawDate: typeof draw.date === 'string' ? draw.date : DEFAULT_SETTINGS.drawDate,
          whatsappUrl: typeof draw.whatsapp_url === 'string' ? draw.whatsapp_url : DEFAULT_SETTINGS.whatsappUrl,
          shareValue: typeof bolao.share_value === 'number' ? bolao.share_value : DEFAULT_SETTINGS.shareValue,
        })
        setError('')
      })
    return () => { active = false }
  }, [])

  return { settings, error }
}

function useRoute() {
  const read = () => (window.location.hash.replace('#/', '') || 'home') as View
  const [route, setRoute] = useState<View>(read())
  useEffect(() => {
    const handler = () => setRoute(read())
    window.addEventListener('hashchange', handler)
    return () => window.removeEventListener('hashchange', handler)
  }, [])
  const navigate = useCallback((view: View) => { window.location.hash = `/${view}` }, [])
  return { route, navigate }
}

function useAuthRole() {
  const [role, setRole] = useState<UserRole | null>(null)
  const [ready, setReady] = useState(!supabase)
  const [error, setError] = useState('')

  useEffect(() => {
    const client = supabase
    if (!client) return
    let active = true
    let lookupId = 0
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      const currentLookup = ++lookupId
      if (!session) {
        setRole(null)
        setError('')
        setReady(true)
        return
      }

      setRole(null)
      setReady(false)
      window.setTimeout(() => {
        void (async () => {
          const { data, error: profileError } = await client
            .from('profiles')
            .select('role, active')
            .eq('id', session.user.id)
            .maybeSingle()

          if (!active || currentLookup !== lookupId) return
          if (profileError) {
            console.error('Não foi possível carregar o perfil autenticado.', profileError)
            setError('Não foi possível carregar seu perfil. Tente novamente.')
            setRole(null)
          } else if (!data || !data.active) {
            setError('Esta conta não possui um perfil ativo. Fale com o organizador.')
            setRole(null)
          } else {
            setError('')
            setRole(data.role)
          }
          setReady(true)
        })()
      }, 0)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  return { role, ready, error }
}

function Countdown({ drawDate = DRAW_DATE }: { drawDate?: string }) {
  const [remaining, setRemaining] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 })
  useEffect(() => {
    const update = () => {
      const diff = Math.max(0, new Date(drawDate).getTime() - Date.now())
      setRemaining({
        days: Math.floor(diff / 86400000),
        hours: Math.floor((diff / 3600000) % 24),
        minutes: Math.floor((diff / 60000) % 60),
        seconds: Math.floor((diff / 1000) % 60),
      })
    }
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [drawDate])
  return (
    <div className="countdown" aria-label="Contagem regressiva para o sorteio">
      {Object.entries(remaining).map(([label, value]) => (
        <div className="countdown-unit" key={label}>
          <strong>{String(value).padStart(2, '0')}</strong>
          <span>{label === 'days' ? 'DIAS' : label === 'hours' ? 'HORAS' : label === 'minutes' ? 'MIN' : 'SEG'}</span>
        </div>
      ))}
    </div>
  )
}

function getDrawLabels(drawDate: string) {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(drawDate))
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value ?? ''
  return {
    day: value('day'),
    month: value('month').toUpperCase(),
    year: value('year'),
    time: `${value('hour')}h${value('minute')}`,
  }
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand ${compact ? 'brand--compact' : ''}`}>
      <div className="brand-mark"><img src="/favicon.svg" alt="" /></div>
      <div>
        <strong>BOLÃO DA VIRADA</strong>
        <small>MEGA-SENA · 2026</small>
      </div>
    </div>
  )
}

function PublicHome({ navigate, userRole }: { navigate: (view: View) => void; userRole: UserRole | null }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const { settings } = useBolaoSettings()
  const drawLabels = getDrawLabels(settings.drawDate)
  const accountView: View = userRole === 'admin' ? 'admin' : 'participant'
  const openAccount = () => navigate(userRole ? accountView : 'login')
  const accountLabel = userRole ? 'Minha conta' : 'Acessar minha conta'
  const faqs = [
    ['Como participar do bolão?', 'O administrador cadastra cada participante e confirma o pagamento da cota antes do fechamento das apostas.'],
    ['Como receberei meu bilhete?', 'Os comprovantes disponíveis pelo organizador podem ser consultados na área exclusiva de participante.'],
    ['Como os resultados são conferidos?', 'Cada jogo é comparado com os seis números oficiais publicados após o sorteio, com validação antes da divulgação.'],
  ]
  return (
    <div className="public-shell">
      <header className="topbar">
        <button className="brand-button" onClick={() => navigate('home')} aria-label="Ir para o início"><Brand /></button>
        <nav className={menuOpen ? 'nav nav--open' : 'nav'} aria-label="Navegação principal">
          <button onClick={() => document.getElementById('como-funciona')?.scrollIntoView({ behavior: 'smooth' })}>Como funciona</button>
          <button onClick={() => navigate('result')}>Nosso resultado</button>
          <button onClick={() => document.getElementById('faq')?.scrollIntoView({ behavior: 'smooth' })}>Dúvidas</button>
        </nav>
        <button className="account-button" onClick={openAccount}><UserRound size={17} /> {accountLabel}</button>
        <button className="menu-button" onClick={() => setMenuOpen(!menuOpen)} aria-label="Abrir menu">{menuOpen ? <X /> : <Menu />}</button>
      </header>

      <main>
        <section className="hero-section">
          <div className="hero-grid">
            <div className="hero-copy">
              <div className="eyebrow"><span /> Participação oficial · Mega da Virada 2026</div>
              <h1>Nosso bolão<br /><em>da Virada</em></h1>
              <p className="hero-lead">Mais jogos, organização transparente e uma experiência exclusiva para acompanhar cada aposta.</p>
              <div className="hero-actions">
                <button className="primary-button" onClick={openAccount}>{accountLabel} <ArrowRight size={18} /></button>
                <a className="whatsapp-button" href={settings.whatsappUrl} target="_blank" rel="noreferrer">Entrar no grupo do WhatsApp <ChevronRight size={17} /></a>
              </div>
            </div>
            <div className="draw-card">
              <div className="draw-card-top">
                <span>SORTEIO OFICIAL</span>
                <BadgeCheck size={18} />
              </div>
              <div className="mega-illustration" aria-hidden="true">
                <span className="mega-ball mega-ball--jade">M</span>
                <span className="mega-ball mega-ball--gold">E</span>
                <span className="mega-ball mega-ball--coral">G</span>
                <span className="mega-ball mega-ball--mint">A</span>
                <span className="mega-ball mega-ball--year">26</span>
                <span className="mega-illustration-caption">NOSSA VIRADA · NOSSA SORTE</span>
              </div>
              <div className="draw-date"><strong>{drawLabels.day}</strong><div><span>{drawLabels.month}</span><b>{drawLabels.year}</b></div></div>
              <Countdown drawDate={settings.drawDate} />
              <div className="draw-meta"><Clock3 size={15} /> {drawLabels.time} · Horário de Brasília</div>
            </div>
          </div>
        </section>

        <section className="trust-strip">
          <div><ReceiptText /><span><strong>Cota única</strong><small>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(settings.shareValue / 100)} por participante</small></span></div>
          <div><TicketCheck /><span><strong>Jogos cadastrados</strong><small>Todos visíveis aos participantes</small></span></div>
          <div><ShieldCheck /><span><strong>Conferência segura</strong><small>Validação antes da publicação</small></span></div>
        </section>

        <section className="information-section" id="como-funciona">
          <div className="section-heading">
            <span>Como participar</span>
            <h2>Clareza em cada etapa</h2>
          </div>
          <div className="steps-grid">
            <article><b>01</b><div className="step-icon"><WalletCards /></div><h3>Garanta sua cota</h3><p>O pagamento é confirmado pelo administrador e registrado no sistema.</p></article>
            <article><b>02</b><div className="step-icon"><TicketCheck /></div><h3>Acompanhe os jogos</h3><p>Todos os participantes podem consultar os números cadastrados no bolão.</p></article>
            <article><b>03</b><div className="step-icon"><Trophy /></div><h3>Confira o resultado</h3><p>Os acertos são apresentados após a validação do resultado oficial.</p></article>
          </div>
        </section>

        <section className="numbers-section">
          <div>
            <span className="section-kicker">Premiação</span>
            <h2>Uma plataforma preparada para o grande momento.</h2>
            <p>Acompanhe a premiação por categoria, sem estimativas individuais até que os dados oficiais e as regras de divisão sejam confirmados.</p>
          </div>
          <div className="prize-grid">
            <div><span>SEIS ACERTOS</span><strong>SENA</strong></div>
            <div><span>CINCO ACERTOS</span><strong>QUINA</strong></div>
            <div><span>QUATRO ACERTOS</span><strong>QUADRA</strong></div>
          </div>
        </section>

        <section className="faq-section" id="faq">
          <div className="section-heading"><span>Dúvidas frequentes</span><h2>Informações importantes</h2></div>
          <div className="faq-list">
            {faqs.map(([question, answer]) => (
              <details key={question}><summary>{question}<CircleHelp size={18} /></summary><p>{answer}</p></details>
            ))}
          </div>
        </section>
      </main>

      <footer>
        <Brand compact />
        <p>Bolão da Mega da Virada 2026</p>
        <button onClick={openAccount}>{userRole ? 'Minha conta' : 'Área do participante'} <ArrowRight size={15} /></button>
      </footer>
    </div>
  )
}

function Login({ navigate, sessionError }: { navigate: (view: View) => void; sessionError: string }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!supabase) { setError('Configure as variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.'); return }
    setLoading(true)
    const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password })
    setLoading(false)
    if (authError) { setError('E-mail ou senha inválidos.'); return }
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', data.user.id).maybeSingle()
    navigate(profile?.role === 'admin' ? 'admin' : 'participant')
  }
  return (
    <div className="login-shell">
      <section className="login-brand">
        <Brand />
        <div className="login-brand-copy">
          <span>ACESSO EXCLUSIVO</span>
          <h1>Sua participação,<br />sempre à mão.</h1>
          <p>Consulte jogos, pagamentos e resultados em uma área protegida individualmente.</p>
        </div>
      </section>
      <section className="login-form-panel">
        <button className="back-link" onClick={() => navigate('home')}>← Voltar ao início</button>
        <form className="login-card" onSubmit={submit}>
          <div className="login-icon"><ShieldCheck /></div>
          <h2>Bem-vindo</h2>
          <p>Entre com suas credenciais fornecidas pelo organizador.</p>
          <label>E-mail
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="nome@email.com" required />
          </label>
          <label>Senha
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Sua senha" required />
          </label>
          {(error || sessionError) && <div className="form-error">{error || sessionError}</div>}
          <button className="primary-button full" type="submit" disabled={loading}>{loading ? 'Entrando...' : 'Entrar na minha conta'} <ArrowRight size={18} /></button>
          <button className="forgot-button" type="button" onClick={async () => {
            if (!supabase || !email) { setError('Informe seu e-mail para recuperar a senha.'); return }
            const { error: resetError } = await supabase.auth.resetPasswordForEmail(email)
            setError(resetError ? 'Não foi possível solicitar a recuperação.' : 'Verifique seu e-mail para continuar.')
          }}>Esqueci minha senha</button>
        </form>
      </section>
    </div>
  )
}

function DashboardShell({
  navigate,
  role,
  activeView,
  children,
}: {
  navigate: (view: View) => void
  role: 'participant' | 'admin'
  activeView: View
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const items: Array<{ label: string; view: View; Icon: typeof LayoutDashboard }> = role === 'admin'
    ? [
        { label: 'Visão geral', view: 'admin', Icon: LayoutDashboard },
        { label: 'Participantes', view: 'admin-participants', Icon: Users },
        { label: 'Jogos', view: 'admin-games', Icon: TicketCheck },
        { label: 'Resultado', view: 'result', Icon: Trophy },
        { label: 'Configurações', view: 'admin-settings', Icon: Settings },
      ]
    : [
        { label: 'Minha área', view: 'participant', Icon: LayoutDashboard },
        { label: 'Meus jogos', view: 'participant-games', Icon: TicketCheck },
        { label: 'Participantes', view: 'participant-directory', Icon: Users },
        { label: 'Resultado', view: 'result', Icon: Trophy },
      ]
  return (
    <div className="dashboard-shell">
      <aside className={open ? 'sidebar sidebar--open' : 'sidebar'}>
        <Brand compact />
        <nav>
          {items.map(({ label, view, Icon }) => (
            <button className={view === activeView ? 'active' : ''} key={label} onClick={() => {
              navigate(view)
              setOpen(false)
            }}>
              <Icon size={18} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <button className="logout-button" onClick={async () => { await supabase?.auth.signOut(); navigate('home') }}>
          <LogOut size={17} /> Sair
        </button>
      </aside>
      <div className="dashboard-main">
        <header className="dashboard-header">
          <button className="sidebar-toggle" onClick={() => setOpen(!open)} aria-label="Abrir menu"><Menu /></button>
          <div className="dashboard-user">
            <div className="avatar"><UserRound /></div>
            <div><strong>{role === 'admin' ? 'Organizador' : 'Participante'}</strong><small>{role === 'admin' ? 'Painel administrativo' : 'Área exclusiva'}</small></div>
          </div>
        </header>
        <main className="dashboard-content">{children}</main>
      </div>
    </div>
  )
}

function EmptyState({ icon: Icon, title, text }: { icon: typeof Users; title: string; text: string }) {
  return (
    <div className="empty-state">
      <div><Icon /></div>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  )
}

function Participant({ navigate }: { navigate: (view: View) => void }) {
  const { settings } = useBolaoSettings()
  const [participant, setParticipant] = useState<{
    id: string
    payment_status: string
    share_value: number
  } | null>(null)
  const [gameCount, setGameCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!supabase) {
      setError('Supabase não está configurado neste ambiente.')
      setLoading(false)
      return
    }

    const client = supabase
    let active = true
    const loadParticipant = async () => {
      const { data: { user }, error: userError } = await client.auth.getUser()
      if (userError || !user) {
        if (active) {
          setError(`Não foi possível carregar sua conta: ${userError?.message ?? 'sessão ausente'}`)
          setLoading(false)
        }
        return
      }

      const { data, error: participantError } = await client
        .from('participants')
        .select('id, payment_status, share_value')
        .eq('user_id', user.id)
        .maybeSingle()
      if (participantError) {
        if (active) {
          setError(`Não foi possível carregar sua participação: ${participantError.message}`)
          setLoading(false)
        }
        return
      }
      if (!data) {
        if (active) {
          setError('Sua conta ainda não está vinculada a um cadastro de participante. Fale com o organizador.')
          setLoading(false)
        }
        return
      }

      const { count, error: gamesError } = await client
        .from('games')
        .select('id', { count: 'exact', head: true })
        .eq('participant_id', data.id)
      if (!active) return
      if (gamesError) {
        setError(`Não foi possível carregar seus jogos: ${gamesError.message}`)
        setLoading(false)
        return
      }
      setParticipant(data)
      setGameCount(count ?? 0)
      setError('')
      setLoading(false)
    }

    void loadParticipant()
    return () => { active = false }
  }, [])

  return (
    <DashboardShell navigate={navigate} role="participant" activeView="participant">
      <div className="page-heading">
        <div><span>Área exclusiva</span><h1>Minha participação</h1></div>
      </div>
      {error && <div className="form-error dashboard-error">{error}</div>}
      <section className="participant-summary">
        <article><span>Pagamento</span><strong className="status-neutral">{loading ? 'Carregando...' : participant?.payment_status === 'paid' ? 'Pago' : participant?.payment_status === 'cancelled' ? 'Cancelado' : 'Pendente'}</strong></article>
        <article><span>Cota</span><strong>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((participant?.share_value ?? settings.shareValue) / 100)}</strong></article>
        <article><span>Seus jogos</span><strong>{loading ? '...' : gameCount}</strong></article>
      </section>
      <section className="dashboard-section">
        <div className="section-toolbar">
          <div><span>Área do participante</span><h2>Acompanhe sua participação</h2></div>
          <button onClick={() => navigate('participant-games')}>Ver jogos do bolão</button>
        </div>
        <div className="list-message">Aqui você acompanha o status da sua cota e a quantidade de jogos vinculados à sua participação.</div>
      </section>
    </DashboardShell>
  )
}

function ParticipantGames({ navigate }: { navigate: (view: View) => void }) {
  const [games, setGames] = useState<Array<{
    id: string
    label: string | null
    participantId: string
    numbers: number[]
    closed: boolean
    hits: number | null
    prizeTier: string | null
  }>>([])
  const [participantId, setParticipantId] = useState<string | null>(null)
  const [winningNumbers, setWinningNumbers] = useState<number[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadGames = useCallback(async () => {
    if (!supabase) {
      setError('Supabase não está configurado neste ambiente.')
      setLoading(false)
      return
    }
    setLoading(true)
    const [{ data: { user }, error: userError }, { data: gameRows, error: gamesError }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from('games').select('id, label, participant_id, closed').order('created_at', { ascending: false }),
    ])
    if (userError || !user) {
      setError(`Não foi possível validar sua conta: ${userError?.message ?? 'sessão ausente'}`)
      setLoading(false)
      return
    }
    if (gamesError) {
      setError(`Não foi possível carregar os jogos do bolão: ${gamesError.message}`)
      setLoading(false)
      return
    }

    const { data: participant, error: participantError } = await supabase
      .from('participants')
      .select('id')
      .eq('user_id', user.id)
      .maybeSingle()
    if (participantError) {
      setError(`Não foi possível localizar sua participação: ${participantError.message}`)
      setLoading(false)
      return
    }

    const { data: publishedResult, error: resultError } = await supabase
      .from('lottery_results')
      .select('id, numbers')
      .eq('draw_name', 'Mega da Virada 2026')
      .eq('status', 'published')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (resultError) {
      setError(`Não foi possível carregar o resultado publicado: ${resultError.message}`)
      setLoading(false)
      return
    }

    const gameIds = (gameRows ?? []).map(game => game.id)
    let numberRows: Array<{ game_id: string; number: number; position: number }> = []
    if (gameIds.length > 0) {
      const { data, error: numbersError } = await supabase
        .from('game_numbers')
        .select('game_id, number, position')
        .in('game_id', gameIds)
        .order('position')
      if (numbersError) {
        setError(`Não foi possível carregar as dezenas dos jogos: ${numbersError.message}`)
        setLoading(false)
        return
      }
      numberRows = data ?? []
    }

    let checkRows: Array<{ game_id: string; hits: number; prize_tier: string | null }> = []
    if (publishedResult) {
      const { data, error: checksError } = await supabase
        .from('game_checks')
        .select('game_id, hits, prize_tier')
        .eq('result_id', publishedResult.id)
      if (checksError) {
        setError(`Não foi possível carregar os acertos publicados: ${checksError.message}`)
        setLoading(false)
        return
      }
      checkRows = data ?? []
    }

    const numbersByGame = new Map<string, number[]>()
    const checksByGame = new Map(checkRows.map(check => [check.game_id, check]))
    for (const row of numberRows) {
      const numbers = numbersByGame.get(row.game_id) ?? []
      numbers.push(row.number)
      numbersByGame.set(row.game_id, numbers)
    }
    setWinningNumbers(publishedResult?.numbers ?? [])
    setParticipantId(participant?.id ?? null)
    setGames((gameRows ?? []).map(game => ({
      id: game.id,
      label: game.label,
      participantId: game.participant_id,
      numbers: numbersByGame.get(game.id) ?? [],
      closed: game.closed,
      hits: checksByGame.get(game.id)?.hits ?? null,
      prizeTier: checksByGame.get(game.id)?.prize_tier ?? null,
    })))
    setError('')
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadGames()
  }, [loadGames])

  return (
    <DashboardShell navigate={navigate} role="participant" activeView="participant-games">
      <div className="page-heading">
        <div><span>Área exclusiva</span><h1>Meus jogos</h1></div>
      </div>
      {error && <div className="form-error dashboard-error">{error}</div>}
      <section className="dashboard-section">
        <div className="section-toolbar">
          <div><span>Visível para os participantes</span><h2>Todos os jogos do bolão</h2></div>
          <div className="participant-games-toolbar">
            <span className="games-total">{games.length} {games.length === 1 ? 'jogo' : 'jogos'}</span>
            <button type="button" onClick={() => void loadGames()} disabled={loading}>Atualizar</button>
          </div>
        </div>
        {loading ? <div className="list-message">Carregando jogos...</div> : games.length === 0 ? (
          <EmptyState icon={TicketCheck} title="Nenhum jogo cadastrado" text="Os jogos aparecerão aqui assim que forem cadastrados pelo organizador." />
        ) : (
          <div className="games-list">
            {games.map((game, index) => (
              <article className="game-card" key={game.id}>
                <div className="game-card-heading">
                  <div><span>{game.participantId === participantId ? 'SEU JOGO' : `JOGO ${String(games.length - index).padStart(2, '0')}`}</span><h3>{game.label || 'Aposta registrada'}</h3></div>
                  <span className={game.closed ? 'game-state game-state--closed' : 'game-state'}>{game.closed ? 'Fechado' : 'Aberto'}</span>
                </div>
                <div className="game-balls">
                  {game.numbers.map(number => (
                    <span className={winningNumbers.includes(number) ? 'game-ball-hit' : ''} key={number}>
                      {String(number).padStart(2, '0')}
                    </span>
                  ))}
                </div>
                {game.hits !== null && (
                  <div className={`game-result-badge ${game.hits >= 4 ? 'game-result-badge--hit' : ''}`}>
                    {game.hits} {game.hits === 1 ? 'acerto' : 'acertos'}
                    {game.prizeTier && game.prizeTier !== 'none' ? ` · ${game.prizeTier === 'quadra' ? 'Quadra' : game.prizeTier === 'quina' ? 'Quina' : 'Sena'}` : ''}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </DashboardShell>
  )
}

function ParticipantDirectory({ navigate }: { navigate: (view: View) => void }) {
  const [participants, setParticipants] = useState<Array<{ full_name: string; share_value: number }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadParticipants = useCallback(async () => {
    if (!supabase) {
      setError('Supabase não está configurado neste ambiente.')
      setLoading(false)
      return
    }

    setLoading(true)
    const { data, error: queryError } = await supabase
      .from('participant_directory')
      .select('full_name, share_value')
      .order('full_name')
    if (queryError) {
      setError(`Não foi possível carregar os participantes: ${queryError.message}`)
      setLoading(false)
      return
    }
    setParticipants(data ?? [])
    setError('')
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadParticipants()
  }, [loadParticipants])

  const totalShares = participants.reduce((total, participant) => total + participant.share_value, 0)
  const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

  return (
    <DashboardShell navigate={navigate} role="participant" activeView="participant-directory">
      <div className="page-heading">
        <div><span>Transparência</span><h1>Participantes do bolão</h1></div>
        <button className="secondary-button" type="button" onClick={() => void loadParticipants()} disabled={loading}>
          {loading ? 'Carregando...' : 'Atualizar'}
        </button>
      </div>
      {error && <div className="form-error dashboard-error">{error}</div>}
      <section className="participant-summary">
        <article><span>Participantes ativos</span><strong>{loading ? '...' : participants.length}</strong></article>
        <article><span>Total das cotas cadastradas</span><strong>{loading ? '...' : money.format(totalShares / 100)}</strong></article>
      </section>
      <section className="dashboard-section">
        <div className="section-toolbar">
          <div><span>Lista compartilhada</span><h2>Quem está participando</h2></div>
        </div>
        <p className="directory-note">A lista mostra nomes e valores das cotas. E-mails e situação de pagamento não são exibidos.</p>
        {loading ? <div className="list-message">Carregando participantes...</div> : participants.length === 0 ? (
          <EmptyState icon={Users} title="Nenhum participante ativo" text="Os participantes ativos aparecerão aqui." />
        ) : (
          <div className="participant-directory-list">
            {participants.map((participant, index) => (
              <article key={`${participant.full_name}-${index}`}>
                <div className="participant-avatar"><UserRound size={17} /></div>
                <strong>{participant.full_name}</strong>
                <span>{money.format(participant.share_value / 100)}</span>
              </article>
            ))}
          </div>
        )}
      </section>
    </DashboardShell>
  )
}

function Admin({ navigate }: { navigate: (view: View) => void }) {
  const { settings } = useBolaoSettings()
  const [participants, setParticipants] = useState<Array<{
    id: string
    full_name: string
    email: string | null
    payment_status: string
    share_value: number
  }>>([])
  const [gameCount, setGameCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [dashboardError, setDashboardError] = useState('')

  const loadDashboard = useCallback(async () => {
    if (!supabase) {
      setDashboardError('Supabase não está configurado neste ambiente.')
      setLoading(false)
      return
    }

    setLoading(true)
    const [participantsResult, gamesResult] = await Promise.all([
      supabase
        .from('participants')
        .select('id, full_name, email, payment_status, share_value')
        .order('created_at', { ascending: false }),
      supabase.from('games').select('id', { count: 'exact', head: true }),
    ])

    if (participantsResult.error) {
      setDashboardError(`Não foi possível carregar participantes: ${participantsResult.error.message}`)
    } else if (gamesResult.error) {
      setDashboardError(`Não foi possível carregar os jogos: ${gamesResult.error.message}`)
    } else {
      setDashboardError('')
      setParticipants(participantsResult.data ?? [])
      setGameCount(gamesResult.count ?? 0)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadDashboard()
  }, [loadDashboard])

  const paidParticipants = participants.filter(participant => participant.payment_status === 'paid')
  const collected = paidParticipants.reduce((total, participant) => total + participant.share_value, 0)
  const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
  const metrics = [
    ['Participantes', String(participants.length), Users],
    ['Pagamentos confirmados', String(paidParticipants.length), WalletCards],
    ['Arrecadado', money.format(collected / 100), ReceiptText],
    ['Jogos cadastrados', String(gameCount), TicketCheck],
  ] as const

  return (
    <DashboardShell navigate={navigate} role="admin" activeView="admin">
      <div className="page-heading">
        <div><span>Painel administrativo</span><h1>Visão geral</h1></div>
        <button className="primary-button small" onClick={() => setShowCreateForm(true)}><Users size={17} /> Novo participante</button>
      </div>
      {dashboardError && <div className="form-error dashboard-error">{dashboardError}</div>}
      <section className="metric-grid">
        {metrics.map(([label, value, Icon]) => (
          <article key={label}><div className="metric-icon"><Icon /></div><span>{label}</span><strong>{value}</strong></article>
        ))}
      </section>
      <div className="admin-grid">
        <section className="dashboard-section">
          <div className="section-toolbar">
            <div><span>Participantes</span><h2>Cadastros recentes</h2></div>
            <button onClick={() => setShowCreateForm(true)}>Adicionar</button>
          </div>
          {loading ? (
            <div className="list-message">Carregando participantes...</div>
          ) : participants.length === 0 ? (
            <EmptyState icon={Users} title="Nenhum participante cadastrado" text="Adicione o primeiro participante para iniciar o bolão." />
          ) : (
            <div className="participant-list">
              {participants.map(participant => (
                <article key={participant.id}>
                  <div className="participant-avatar"><UserRound size={17} /></div>
                  <div className="participant-details">
                    <strong>{participant.full_name}</strong>
                    <span>{participant.email ?? 'E-mail não informado'}</span>
                  </div>
                  <span className={`payment-badge payment-badge--${participant.payment_status}`}>
                    {participant.payment_status === 'paid' ? 'Pago' : participant.payment_status === 'pending' ? 'Pendente' : 'Cancelado'}
                  </span>
                </article>
              ))}
            </div>
          )}
        </section>
        <section className="dashboard-section">
          <div className="section-toolbar"><div><span>Sorteio</span><h2>Situação do resultado</h2></div></div>
          <div className="result-status"><Clock3 /><div><strong>Aguardando sorteio</strong><span>{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(settings.drawDate))}</span></div></div>
        </section>
      </div>
      {showCreateForm && (
        <ParticipantCreateForm
          onClose={() => setShowCreateForm(false)}
          onCreated={async () => {
            setShowCreateForm(false)
            await loadDashboard()
          }}
        />
      )}
    </DashboardShell>
  )
}

function ParticipantCreateForm({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: () => Promise<void>
}) {
  const { settings } = useBolaoSettings()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [shareAmount, setShareAmount] = useState((settings.shareValue / 100).toFixed(2))
  const [paymentStatus, setPaymentStatus] = useState<'pending' | 'paid'>('pending')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setShareAmount((settings.shareValue / 100).toFixed(2))
  }, [settings.shareValue])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!supabase) {
      setError('Supabase não está configurado neste ambiente.')
      return
    }

    const amount = Number(shareAmount.replace(',', '.'))
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Informe um valor de cota válido.')
      return
    }

    setSaving(true)
    const { error: createError } = await supabase.functions.invoke('create-participant', {
      body: {
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        shareValue: Math.round(amount * 100),
        paymentStatus,
      },
    })
    setSaving(false)
    if (createError) {
      setError(`Não foi possível cadastrar: ${await getFunctionErrorMessage(createError)}`)
      return
    }
    await onCreated()
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={event => {
      if (event.target === event.currentTarget && !saving) onClose()
    }}>
      <form className="participant-form" onSubmit={submit}>
        <div className="form-heading">
          <div><span>GERENCIAMENTO</span><h2>Novo participante</h2></div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Fechar" disabled={saving}><X size={20} /></button>
        </div>
        <p>Será criada uma conta individual. Compartilhe a senha inicial com o participante por um canal seguro.</p>
        <label>Nome completo
          <input value={fullName} onChange={event => setFullName(event.target.value)} maxLength={120} required />
        </label>
        <label>E-mail de acesso
          <input type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required />
        </label>
        <label>Senha inicial
          <input type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} minLength={8} required />
        </label>
        <div className="form-row">
          <label>Valor da cota (R$)
            <input type="number" min="0.01" step="0.01" value={shareAmount} onChange={event => setShareAmount(event.target.value)} required />
          </label>
          <label>Pagamento
            <select value={paymentStatus} onChange={event => setPaymentStatus(event.target.value === 'paid' ? 'paid' : 'pending')}>
              <option value="pending">Pendente</option>
              <option value="paid">Pago</option>
            </select>
          </label>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="secondary-button" onClick={onClose} disabled={saving}>Cancelar</button>
          <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Cadastrando...' : 'Cadastrar participante'}</button>
        </div>
      </form>
    </div>
  )
}

function AdminParticipants({ navigate }: { navigate: (view: View) => void }) {
  const [participants, setParticipants] = useState<Array<{
    id: string
    full_name: string
    email: string | null
    payment_status: string
    share_value: number
  }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [deletingParticipantId, setDeletingParticipantId] = useState<string | null>(null)

  const loadParticipants = useCallback(async () => {
    if (!supabase) {
      setError('Supabase não está configurado neste ambiente.')
      setLoading(false)
      return
    }
    setLoading(true)
    const { data, error: queryError } = await supabase
      .from('participants')
      .select('id, full_name, email, payment_status, share_value')
      .order('created_at', { ascending: false })
    if (queryError) setError(`Não foi possível carregar participantes: ${queryError.message}`)
    else {
      setError('')
      setParticipants(data ?? [])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadParticipants()
  }, [loadParticipants])

  const deleteParticipant = async (participant: ParticipantListItem) => {
    if (!supabase) {
      setError('Supabase não está configurado neste ambiente.')
      return
    }
    if (!window.confirm(`Excluir ${participant.full_name}? A conta de login, todos os jogos e os pagamentos vinculados serão apagados permanentemente.`)) return

    setDeletingParticipantId(participant.id)
    setError('')
    const { error: deleteError } = await supabase.functions.invoke('delete-participant', {
      body: { participantId: participant.id },
    })
    if (deleteError) {
      setError(`Não foi possível excluir o participante: ${await getFunctionErrorMessage(deleteError)}`)
    } else {
      await loadParticipants()
    }
    setDeletingParticipantId(null)
  }

  return (
    <DashboardShell navigate={navigate} role="admin" activeView="admin-participants">
      <div className="page-heading">
        <div><span>Gerenciamento</span><h1>Participantes</h1></div>
        <button className="primary-button small" onClick={() => setShowCreateForm(true)}><Users size={17} /> Novo participante</button>
      </div>
      {error && <div className="form-error dashboard-error">{error}</div>}
      <section className="dashboard-section">
        <div className="section-toolbar"><div><span>Cadastro</span><h2>Todos os participantes</h2></div></div>
        {loading ? <div className="list-message">Carregando participantes...</div> : participants.length === 0 ? (
          <EmptyState icon={Users} title="Nenhum participante cadastrado" text="Adicione o primeiro participante para iniciar o bolão." />
        ) : (
          <ParticipantList
            participants={participants}
            onDelete={deleteParticipant}
            deletingParticipantId={deletingParticipantId}
          />
        )}
      </section>
      {showCreateForm && (
        <ParticipantCreateForm
          onClose={() => setShowCreateForm(false)}
          onCreated={async () => {
            setShowCreateForm(false)
            await loadParticipants()
          }}
        />
      )}
    </DashboardShell>
  )
}

type ParticipantListItem = {
  id: string
  full_name: string
  email: string | null
  payment_status: string
  share_value: number
}

function ParticipantList({
  participants,
  onDelete,
  deletingParticipantId,
}: {
  participants: ParticipantListItem[]
  onDelete: (participant: ParticipantListItem) => void
  deletingParticipantId: string | null
}) {
  return (
    <div className="participant-list">
      {participants.map(participant => (
        <article key={participant.id}>
          <div className="participant-avatar"><UserRound size={17} /></div>
          <div className="participant-details">
            <strong>{participant.full_name}</strong>
            <span>{participant.email ?? 'E-mail não informado'}</span>
          </div>
          <span className={`payment-badge payment-badge--${participant.payment_status}`}>
            {participant.payment_status === 'paid' ? 'Pago' : participant.payment_status === 'pending' ? 'Pendente' : 'Cancelado'}
          </span>
          <button
            type="button"
            className="participant-delete-button"
            onClick={() => onDelete(participant)}
            disabled={deletingParticipantId === participant.id}
            aria-label={`Excluir participante ${participant.full_name}`}
            title="Excluir participante e todos os dados relacionados"
          >
            {deletingParticipantId === participant.id ? '...' : <Trash2 size={16} />}
          </button>
        </article>
      ))}
    </div>
  )
}

type GameListItem = {
  id: string
  label: string | null
  participantName: string
  numbers: number[]
  closed: boolean
  hits: number | null
  prizeTier: string | null
}

function AdminGames({ navigate }: { navigate: (view: View) => void }) {
  const [games, setGames] = useState<GameListItem[]>([])
  const [winningNumbers, setWinningNumbers] = useState<number[]>([])
  const [participants, setParticipants] = useState<Array<{ id: string; full_name: string }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [deletingGameId, setDeletingGameId] = useState<string | null>(null)

  const loadGames = useCallback(async () => {
    if (!supabase) {
      setError('Supabase não está configurado neste ambiente.')
      setLoading(false)
      return
    }
    setLoading(true)
    const { data: gameRows, error: gamesError } = await supabase
      .from('games')
      .select('id, label, participant_id, closed')
      .order('created_at', { ascending: false })
    if (gamesError) {
      setError(`Não foi possível carregar os jogos: ${gamesError.message}`)
      setLoading(false)
      return
    }

    const { data: latestResult, error: resultError } = await supabase
      .from('lottery_results')
      .select('id, numbers, status')
      .eq('draw_name', 'Mega da Virada 2026')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (resultError) {
      setError(`Não foi possível carregar o resultado para conferir os jogos: ${resultError.message}`)
      setLoading(false)
      return
    }

    const { data: participantRows, error: participantsError } = await supabase
      .from('participants')
      .select('id, full_name, active')
      .order('full_name')
    if (participantsError) {
      setError(`Não foi possível carregar os participantes: ${participantsError.message}`)
      setLoading(false)
      return
    }

    const gameIds = (gameRows ?? []).map(game => game.id)
    let numberRows: Array<{ game_id: string; number: number; position: number }> = []
    if (gameIds.length > 0) {
      const { data, error: numbersError } = await supabase
        .from('game_numbers')
        .select('game_id, number, position')
        .in('game_id', gameIds)
        .order('position')
      if (numbersError) {
        setError(`Não foi possível carregar os números dos jogos: ${numbersError.message}`)
        setLoading(false)
        return
      }
      numberRows = data ?? []
    }

    let checkRows: Array<{ game_id: string; hits: number; prize_tier: string | null }> = []
    if (latestResult && (latestResult.status === 'validated' || latestResult.status === 'published')) {
      const { data, error: checksError } = await supabase
        .from('game_checks')
        .select('game_id, hits, prize_tier')
        .eq('result_id', latestResult.id)
      if (checksError) {
        setError(`Não foi possível carregar os acertos dos jogos: ${checksError.message}`)
        setLoading(false)
        return
      }
      checkRows = data ?? []
    }

    const names = new Map((participantRows ?? []).map(participant => [participant.id, participant.full_name]))
    const numbersByGame = new Map<string, number[]>()
    const checksByGame = new Map(checkRows.map(check => [check.game_id, check]))
    for (const row of numberRows) {
      const current = numbersByGame.get(row.game_id) ?? []
      current.push(row.number)
      numbersByGame.set(row.game_id, current)
    }

    setParticipants((participantRows ?? []).filter(participant => participant.active))
    setWinningNumbers(
      latestResult?.status === 'validated' || latestResult?.status === 'published'
        ? latestResult.numbers
        : [],
    )
    setGames((gameRows ?? []).map(game => ({
      id: game.id,
      label: game.label,
      participantName: names.get(game.participant_id) ?? 'Participante não encontrado',
      numbers: numbersByGame.get(game.id) ?? [],
      closed: game.closed,
      hits: checksByGame.get(game.id)?.hits ?? null,
      prizeTier: checksByGame.get(game.id)?.prize_tier ?? null,
    })))
    setError('')
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadGames()
  }, [loadGames])

  const deleteGame = async (game: GameListItem) => {
    if (game.closed || !supabase) return
    const gameName = game.label || 'este jogo'
    if (!window.confirm(`Excluir ${gameName}? Essa ação também removerá as dezenas cadastradas.`)) return

    setDeletingGameId(game.id)
    setError('')
    const { data, error: deleteError } = await supabase
      .from('games')
      .delete()
      .eq('id', game.id)
      .select('id')
      .maybeSingle()
    if (deleteError) {
      setError(`Não foi possível excluir o jogo: ${deleteError.message}`)
    } else if (!data) {
      setError('O jogo não foi excluído. Ele pode estar fechado ou já ter sido removido.')
    } else {
      await loadGames()
    }
    setDeletingGameId(null)
  }

  return (
    <DashboardShell navigate={navigate} role="admin" activeView="admin-games">
      <div className="page-heading">
        <div><span>Gerenciamento</span><h1>Jogos do bolão</h1></div>
        <button className="primary-button small" onClick={() => {
          if (participants.length === 0) navigate('admin-participants')
          else setShowCreateForm(true)
        }}>
          {participants.length === 0 ? <><Users size={17} /> Cadastrar participante</> : <><TicketCheck size={17} /> Cadastrar jogo</>}
        </button>
      </div>
      {error && <div className="form-error dashboard-error">{error}</div>}
      <section className="dashboard-section">
        <div className="section-toolbar">
          <div><span>Apostas</span><h2>Jogos cadastrados</h2></div>
          <span className="games-total">{games.length} {games.length === 1 ? 'jogo' : 'jogos'}</span>
        </div>
        {loading ? <div className="list-message">Carregando jogos...</div> : games.length === 0 ? (
          <EmptyState icon={TicketCheck} title="Nenhum jogo cadastrado" text={participants.length === 0 ? 'Cadastre primeiro um participante para associar a aposta.' : 'Cadastre os seis números da primeira aposta.'} />
        ) : (
          <div className="games-list">
            {games.map((game, index) => (
              <article className="game-card" key={game.id}>
                <div className="game-card-heading">
                  <div><span>JOGO {String(games.length - index).padStart(2, '0')}</span><h3>{game.label || 'Aposta registrada'}</h3></div>
                  <div className="game-card-actions">
                    <span className={game.closed ? 'game-state game-state--closed' : 'game-state'}>{game.closed ? 'Fechado' : 'Aberto'}</span>
                    <button
                      type="button"
                      className="game-delete-button"
                      onClick={() => void deleteGame(game)}
                      disabled={game.closed || deletingGameId === game.id}
                      title={game.closed ? 'Jogos fechados não podem ser excluídos' : 'Excluir jogo'}
                      aria-label={`Excluir ${game.label || 'jogo'}`}
                    >
                      {deletingGameId === game.id ? '...' : <Trash2 size={16} />}
                    </button>
                  </div>
                </div>
                <div className="game-balls">
                  {game.numbers.map(number => (
                    <span className={winningNumbers.includes(number) ? 'game-ball-hit' : ''} key={number}>
                      {String(number).padStart(2, '0')}
                    </span>
                  ))}
                </div>
                {game.hits !== null && (
                  <div className={`game-result-badge ${game.hits >= 4 ? 'game-result-badge--hit' : ''}`}>
                    {game.hits} {game.hits === 1 ? 'acerto' : 'acertos'}
                    {game.prizeTier && game.prizeTier !== 'none' ? ` · ${game.prizeTier === 'quadra' ? 'Quadra' : game.prizeTier === 'quina' ? 'Quina' : 'Sena'}` : ''}
                  </div>
                )}
                <div className="game-owner"><UserRound size={15} /> Responsável: <strong>{game.participantName}</strong></div>
              </article>
            ))}
          </div>
        )}
      </section>
      {showCreateForm && (
        <GameCreateForm
          participants={participants}
          onClose={() => setShowCreateForm(false)}
          onCreated={async () => {
            setShowCreateForm(false)
            await loadGames()
          }}
        />
      )}
    </DashboardShell>
  )
}

function GameCreateForm({
  participants,
  onClose,
  onCreated,
}: {
  participants: Array<{ id: string; full_name: string }>
  onClose: () => void
  onCreated: () => Promise<void>
}) {
  const [mode, setMode] = useState<'single' | 'bulk'>('single')
  const [participantId, setParticipantId] = useState(participants[0]?.id ?? '')
  const [label, setLabel] = useState('')
  const [numbersInput, setNumbersInput] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!supabase) {
      setError('Supabase não está configurado neste ambiente.')
      return
    }

    if (!participantId) {
      setError('Selecione o participante responsável pelos jogos.')
      return
    }

    if (mode === 'bulk') {
      const lines = numbersInput.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
      if (lines.length === 0) {
        setError('Cole pelo menos um jogo, com seis dezenas em cada linha.')
        return
      }
      if (lines.length > 100) {
        setError('Cadastre no máximo 100 jogos por lote.')
        return
      }

      const gameLabel = label.trim() || null
      if (gameLabel !== null && gameLabel.length > 80) {
        setError('A identificação do bilhete deve ter no máximo 80 caracteres.')
        return
      }

      const games = lines.map(line => line.split(/[,\s;]+/).filter(Boolean).map(Number))
      const invalidGameIndex = games.findIndex(numbers =>
        numbers.length < 6 ||
        numbers.length > 20 ||
        numbers.some(number => !Number.isInteger(number) || number < 1 || number > 60) ||
        new Set(numbers).size !== numbers.length,
      )
      if (invalidGameIndex !== -1) {
        setError(`Jogo da linha ${invalidGameIndex + 1}: informe de 6 a 20 dezenas diferentes, entre 1 e 60.`)
        return
      }

      setSaving(true)
      const { data: createdCount, error: bulkError } = await supabase.rpc('create_games_bulk', {
        p_participant_id: participantId,
        p_games: games.map(numbers => ({
          label: gameLabel,
          numbers: [...numbers].sort((a, b) => a - b),
        })),
      })
      if (bulkError) {
        setSaving(false)
        setError(`Não foi possível cadastrar o lote: ${bulkError.message}`)
        return
      }
      if (createdCount !== games.length) {
        setSaving(false)
        setError(`O banco confirmou ${createdCount ?? 0} jogos, mas foram enviados ${games.length}. Verifique a lista antes de reenviar.`)
        return
      }
      await onCreated()
      return
    }

    const numbers = numbersInput.trim().split(/[,\s;]+/).filter(Boolean).map(Number)
    if (numbers.length < 6 || numbers.length > 20 || numbers.some(number => !Number.isInteger(number) || number < 1 || number > 60) || new Set(numbers).size !== numbers.length) {
      setError('Informe de 6 a 20 dezenas diferentes, entre 1 e 60.')
      return
    }

    setSaving(true)
    const { data: game, error: gameError } = await supabase
      .from('games')
      .insert({ participant_id: participantId, label: label.trim() || null })
      .select('id')
      .single()
    if (gameError) {
      setSaving(false)
      setError(`Não foi possível criar o jogo: ${gameError.message}`)
      return
    }

    const sortedNumbers = [...numbers].sort((a, b) => a - b)
    const { error: numbersError } = await supabase.from('game_numbers').insert(
      sortedNumbers.map((number, index) => ({ game_id: game.id, number, position: index + 1 })),
    )
    if (numbersError) {
      const { error: cleanupError } = await supabase.from('games').delete().eq('id', game.id)
      setSaving(false)
      setError(cleanupError
        ? `Falha ao salvar os números e também ao remover o jogo incompleto: ${cleanupError.message}`
        : `Não foi possível salvar os números: ${numbersError.message}`)
      return
    }
    await onCreated()
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={event => {
      if (event.target === event.currentTarget && !saving) onClose()
    }}>
      <form className="participant-form" onSubmit={submit}>
        <div className="form-heading">
          <div><span>GERENCIAMENTO</span><h2>Novo jogo</h2></div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Fechar" disabled={saving}><X size={20} /></button>
        </div>
        <p>Associe os jogos cadastrados ao participante selecionado. É permitido repetir um jogo em outra linha.</p>
        <div className="game-entry-modes" role="group" aria-label="Modo de cadastro">
          <button
            type="button"
            className={mode === 'single' ? 'active' : ''}
            onClick={() => {
              setMode('single')
              setNumbersInput('')
              setError('')
            }}
            disabled={saving}
          >
            Um jogo
          </button>
          <button
            type="button"
            className={mode === 'bulk' ? 'active' : ''}
            onClick={() => {
              setMode('bulk')
              setNumbersInput('')
              setError('')
            }}
            disabled={saving}
          >
            Vários jogos
          </button>
        </div>
        <label>{mode === 'bulk' ? 'Participante responsável por todos os jogos' : 'Participante responsável'}
          <select value={participantId} onChange={event => setParticipantId(event.target.value)} required>
            {participants.map(participant => <option value={participant.id} key={participant.id}>{participant.full_name}</option>)}
          </select>
        </label>
        {mode === 'single' ? (
          <>
            <label>Identificação do jogo (opcional)
              <input value={label} onChange={event => setLabel(event.target.value)} maxLength={80} placeholder="Ex.: Bilhete da lotérica" />
            </label>
            <label>Dezenas do jogo (de 6 a 20)
              <input value={numbersInput} onChange={event => setNumbersInput(event.target.value)} placeholder="Ex.: 04, 12, 23, 31, 45, 59" required />
            </label>
          </>
        ) : (
          <>
            <label>Identificação do bilhete (opcional)
              <input value={label} onChange={event => setLabel(event.target.value)} maxLength={80} placeholder="Ex.: Bilhete da lotérica" />
            </label>
            <label>Dezenas (6 a 20 por jogo; somente números, um jogo por linha)
              <textarea
                value={numbersInput}
                onChange={event => setNumbersInput(event.target.value)}
                maxLength={12000}
                rows={8}
                placeholder={'04, 12, 23, 31, 45, 59\n04, 12, 23, 31, 45, 59\n01, 08, 19, 27, 38, 55, 60'}
                required
              />
              <small className="game-bulk-help">Até 100 jogos. A identificação informada acima será usada em todos os jogos deste cadastro. Deixe o campo vazio para cadastrar sem identificação.</small>
            </label>
          </>
        )}
        {error && <div className="form-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="secondary-button" onClick={onClose} disabled={saving}>Cancelar</button>
          <button className="primary-button" type="submit" disabled={saving}>
            {saving ? 'Salvando...' : mode === 'bulk' ? 'Cadastrar jogos' : 'Salvar jogo'}
          </button>
        </div>
      </form>
    </div>
  )
}

function formatDrawDateParts(drawDate: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(drawDate))
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value ?? ''
  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    time: `${value('hour')}:${value('minute')}`,
  }
}

function AdminSettings({ navigate }: { navigate: (view: View) => void }) {
  const { settings, error: loadError } = useBolaoSettings()
  const [drawDate, setDrawDate] = useState('2027-01-01')
  const [drawTime, setDrawTime] = useState('11:00')
  const [whatsappUrl, setWhatsappUrl] = useState(DEFAULT_WHATSAPP_URL)
  const [shareAmount, setShareAmount] = useState('100.00')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const parts = formatDrawDateParts(settings.drawDate)
    setDrawDate(parts.date)
    setDrawTime(parts.time)
    setWhatsappUrl(settings.whatsappUrl)
    setShareAmount((settings.shareValue / 100).toFixed(2))
  }, [settings])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setSaved(false)
    if (!supabase) {
      setError('Supabase não está configurado neste ambiente.')
      return
    }
    let url: URL
    try {
      url = new URL(whatsappUrl.trim())
    } catch {
      setError('Informe um link válido para o grupo do WhatsApp.')
      return
    }
    if (url.protocol !== 'https:') {
      setError('O link do grupo precisa começar com https://.')
      return
    }
    const amount = Number(shareAmount.replace(',', '.'))
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Informe um valor de cota válido.')
      return
    }
    const drawTimestamp = `${drawDate}T${drawTime}:00-03:00`
    if (Number.isNaN(new Date(drawTimestamp).getTime())) {
      setError('Informe uma data e horário válidos.')
      return
    }

    setSaving(true)
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      setSaving(false)
      setError(`Não foi possível validar a sessão: ${userError?.message ?? 'usuário ausente'}`)
      return
    }
    const { error: drawError } = await supabase.from('settings').upsert({
      key: 'draw',
      value: { date: drawTimestamp, whatsapp_url: url.toString() },
      updated_by: user.id,
    })
    if (drawError) {
      setSaving(false)
      setError(`Não foi possível salvar data e WhatsApp: ${drawError.message}`)
      return
    }
    const { error: bolaoError } = await supabase.from('settings').upsert({
      key: 'bolao',
      value: { name: 'BOLÃO DA VIRADA 2026', share_value: Math.round(amount * 100) },
      updated_by: user.id,
    })
    setSaving(false)
    if (bolaoError) {
      setError(`Data e WhatsApp foram salvos, mas o valor da cota falhou: ${bolaoError.message}`)
      return
    }
    setSaved(true)
  }

  return (
    <DashboardShell navigate={navigate} role="admin" activeView="admin-settings">
      <div className="page-heading"><div><span>Gerenciamento</span><h1>Configurações</h1></div></div>
      {loadError && <div className="form-error dashboard-error">{loadError}</div>}
      <form className="settings-form" onSubmit={submit}>
        <section className="dashboard-section">
          <div className="section-toolbar"><div><span>Informações do bolão</span><h2>Detalhes públicos</h2></div></div>
          <div className="settings-fields">
            <label>Valor da cota (R$)
              <input type="number" min="0.01" step="0.01" value={shareAmount} onChange={event => setShareAmount(event.target.value)} required />
            </label>
            <label>Link de convite do WhatsApp
              <input type="url" value={whatsappUrl} onChange={event => setWhatsappUrl(event.target.value)} required />
            </label>
          </div>
        </section>
        <section className="dashboard-section">
          <div className="section-toolbar"><div><span>Sorteio</span><h2>Data e horário</h2></div></div>
          <div className="settings-fields settings-fields--split">
            <label>Data
              <input type="date" value={drawDate} onChange={event => setDrawDate(event.target.value)} required />
            </label>
            <label>Horário de Brasília
              <input type="time" value={drawTime} onChange={event => setDrawTime(event.target.value)} required />
            </label>
          </div>
        </section>
        {(error || saved) && <div className={error ? 'form-error' : 'form-success'}>{error || 'Configurações salvas.'}</div>}
        <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Salvando...' : 'Salvar configurações'}</button>
      </form>
      <AdminResultEntry drawDate={settings.drawDate} />
    </DashboardShell>
  )
}

type ResultRecord = {
  id: string
  numbers: number[]
  status: 'pending' | 'validated' | 'published' | 'rejected'
  source: string
  created_at: string
}

function AdminResultEntry({ drawDate }: { drawDate: string }) {
  const [result, setResult] = useState<ResultRecord | null>(null)
  const [numbers, setNumbers] = useState(['', '', '', '', '', ''])
  const [prizeCounts, setPrizeCounts] = useState({ quadra: 0, quina: 0, sena: 0 })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadResult = useCallback(async () => {
    if (!supabase) {
      setError('Supabase não está configurado neste ambiente.')
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')
    const { data, error: resultError } = await supabase
      .from('lottery_results')
      .select('id, numbers, status, source, created_at')
      .eq('draw_name', 'Mega da Virada 2026')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (resultError) {
      setError(`Não foi possível carregar o resultado: ${resultError.message}`)
      setLoading(false)
      return
    }
    if (!data) {
      setResult(null)
      setNumbers(['', '', '', '', '', ''])
      setPrizeCounts({ quadra: 0, quina: 0, sena: 0 })
      setError('')
      setLoading(false)
      return
    }

    const nextResult: ResultRecord = {
      id: data.id,
      numbers: data.numbers,
      status: data.status,
      source: data.source,
      created_at: data.created_at,
    }
    setResult(nextResult)
    if (nextResult.status === 'pending') {
      setNumbers(nextResult.numbers.map(String))
    } else {
      setNumbers(['', '', '', '', '', ''])
    }
    let checksLoadError = ''
    if (nextResult.status === 'validated' || nextResult.status === 'published') {
      const { data: checks, error: checksError } = await supabase
        .from('game_checks')
        .select('hits')
        .eq('result_id', nextResult.id)
      if (checksError) {
        checksLoadError = `Resultado carregado, mas não foi possível ler a conferência: ${checksError.message}`
      } else {
        setPrizeCounts({
          quadra: (checks ?? []).filter(check => check.hits === 4).length,
          quina: (checks ?? []).filter(check => check.hits === 5).length,
          sena: (checks ?? []).filter(check => check.hits === 6).length,
        })
      }
    } else {
      setPrizeCounts({ quadra: 0, quina: 0, sena: 0 })
    }
    setError(checksLoadError)
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadResult()
  }, [loadResult])

  const saveResult = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setNotice('')
    if (!supabase) {
      setError('Supabase não está configurado neste ambiente.')
      return
    }

    const parsedNumbers = numbers.map(Number)
    if (numbers.some(number => number.trim() === '') ||
        parsedNumbers.some(number => !Number.isInteger(number) || number < 1 || number > 60) ||
        new Set(parsedNumbers).size !== 6) {
      setError('Informe seis números diferentes, entre 1 e 60.')
      return
    }
    if (result && result.status !== 'pending') {
      setError('Este resultado já foi validado. Não é possível substituí-lo nesta tela.')
      return
    }

    setSaving(true)
    const payload = {
      numbers: [...parsedNumbers].sort((a, b) => a - b),
      source: 'Lançamento manual pelo administrador',
      source_url: null,
      fetched_at: new Date().toISOString(),
      draw_date: drawDate,
      status: 'pending' as const,
    }

    let resultId = result?.id
    if (result) {
      const { error: saveError } = await supabase
        .from('lottery_results')
        .update(payload)
        .eq('id', result.id)
      if (saveError) {
        setSaving(false)
        setError(`Não foi possível salvar o resultado: ${saveError.message}`)
        return
      }
    } else {
      const { data: insertedResult, error: saveError } = await supabase
        .from('lottery_results')
        .insert({ ...payload, draw_name: 'Mega da Virada 2026' })
        .select('id')
        .single()
      if (saveError || !insertedResult) {
        setSaving(false)
        setError(`Não foi possível salvar o resultado: ${saveError?.message ?? 'resultado não retornado'}`)
        return
      }
      resultId = insertedResult.id
    }

    const { error: conferenceError } = await supabase.rpc('conference_result', { p_result_id: resultId })
    setSaving(false)
    if (conferenceError) {
      await loadResult()
      setError(`Resultado salvo, mas não foi possível conferir os jogos: ${conferenceError.message}`)
      return
    }
    await loadResult()
    setNotice('Jogos conferidos automaticamente. Veja os acertos na tela Jogos; o resultado ainda não foi publicado.')
  }

  const runConference = async () => {
    if (!supabase || !result) return
    setSaving(true)
    setError('')
    const { error: conferenceError } = await supabase.rpc('conference_result', { p_result_id: result.id })
    setSaving(false)
    if (conferenceError) {
      setError(`Não foi possível conferir os jogos: ${conferenceError.message}`)
      return
    }
    setNotice('Conferência concluída. Revise os acertos antes de publicar.')
    await loadResult()
  }

  const publishResult = async () => {
    if (!supabase || !result) return
    setSaving(true)
    setError('')
    const { error: publishError } = await supabase.rpc('publish_result', { p_result_id: result.id })
    setSaving(false)
    if (publishError) {
      setError(`Não foi possível publicar o resultado: ${publishError.message}`)
      return
    }
    setNotice('Resultado publicado para os participantes.')
    await loadResult()
  }

  const resetSavedResult = async () => {
    if (!supabase || !result) return
    const confirmation = result.status === 'published'
      ? 'Resetar o resultado publicado? Ele deixará de aparecer para todos os participantes, e as marcações de acertos serão apagadas.'
      : 'Resetar este teste? O resultado e todas as marcações de acertos desta conferência serão removidos.'
    if (!window.confirm(confirmation)) return

    setSaving(true)
    setError('')
    const { error: resetError } = await supabase.rpc('reset_result', { p_result_id: result.id })
    setSaving(false)
    if (resetError) {
      setError(`Não foi possível resetar o resultado: ${resetError.message}`)
      return
    }
    await loadResult()
    setNotice('Resultado e acertos removidos. Você pode inserir outras dezenas.')
  }

  return (
    <section className="dashboard-section result-entry">
      <div className="section-toolbar">
        <div><span>Conferência</span><h2>Resultado do sorteio</h2></div>
      </div>
      {loading ? <div className="list-message">Carregando resultado...</div> : (
        <div className="result-entry-content">
          {result?.status === 'published' ? (
            <div className="saved-result">
              <span className="result-state result-state--published">Resultado publicado</span>
              <div className="game-balls result-balls">{result.numbers.map(number => <span key={number}>{String(number).padStart(2, '0')}</span>)}</div>
              <div className="prize-summary">
                <span>Jogos com 4 acertos <strong>{prizeCounts.quadra}</strong></span>
                <span>Jogos com 5 acertos <strong>{prizeCounts.quina}</strong></span>
                <span>Jogos com 6 acertos <strong>{prizeCounts.sena}</strong></span>
              </div>
            </div>
          ) : result?.status === 'validated' ? (
            <div className="saved-result">
              <span className="result-state result-state--validated">Conferido · aguardando publicação</span>
              <div className="game-balls result-balls">{result.numbers.map(number => <span key={number}>{String(number).padStart(2, '0')}</span>)}</div>
              <div className="prize-summary">
                <span>Jogos com 4 acertos <strong>{prizeCounts.quadra}</strong></span>
                <span>Jogos com 5 acertos <strong>{prizeCounts.quina}</strong></span>
                <span>Jogos com 6 acertos <strong>{prizeCounts.sena}</strong></span>
              </div>
              <button className="primary-button" onClick={publishResult} disabled={saving}>{saving ? 'Publicando...' : 'Confirmar e publicar resultado'}</button>
            </div>
          ) : (
            <>
              {result && <div className="result-state result-state--pending">Resultado salvo · falta conferir</div>}
              <form className="result-number-form" onSubmit={saveResult}>
                <p>Digite as seis dezenas. Ao salvar, os jogos serão conferidos automaticamente; o resultado só aparece aos participantes depois da publicação.</p>
                <div className="result-number-inputs">
                  {numbers.map((number, index) => (
                    <input
                      key={index}
                      type="number"
                      min="1"
                      max="60"
                      aria-label={`Dezena ${index + 1}`}
                      value={number}
                      onChange={event => setNumbers(current => current.map((value, position) => position === index ? event.target.value : value))}
                      required
                    />
                  ))}
                </div>
                <div className="result-entry-actions">
                  <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Salvando e conferindo...' : result ? 'Salvar e conferir jogos' : 'Salvar e conferir jogos'}</button>
                  {result && <button className="secondary-button" type="button" onClick={runConference} disabled={saving}>{saving ? 'Conferindo...' : 'Conferir jogos'}</button>}
                </div>
              </form>
            </>
          )}
          {result && (result.status === 'pending' || result.status === 'validated' || result.status === 'published') && (
            <button
              className={`secondary-button reset-test-button ${result.status === 'published' ? 'reset-test-button--published' : ''}`}
              type="button"
              onClick={resetSavedResult}
              disabled={saving}
            >
              {saving ? 'Aguarde...' : result.status === 'published' ? 'Resetar resultado publicado' : 'Resetar teste'}
            </button>
          )}
          {error && <div className="form-error">{error}</div>}
          {notice && <div className="form-success">{notice}</div>}
          {result && <p className="result-source">{result.source} · Registrado {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(result.created_at))}</p>}
        </div>
      )}
    </section>
  )
}

function Result({ navigate, userRole }: { navigate: (view: View) => void; userRole: UserRole | null }) {
  const { settings } = useBolaoSettings()
  const accountView: View = userRole === 'admin' ? 'admin' : 'participant'
  const [publishedNumbers, setPublishedNumbers] = useState<number[] | null>(null)
  const [resultStatus, setResultStatus] = useState<string | null>(null)
  const [resultError, setResultError] = useState('')

  useEffect(() => {
    if (!supabase) return
    let active = true
    const resultQuery = supabase.from('lottery_results').select('numbers, status')
    const visibleResult = userRole === 'admin'
      ? resultQuery.eq('draw_name', 'Mega da Virada 2026')
      : resultQuery.eq('status', 'published')
    void visibleResult
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return
        if (error) {
          console.error('Não foi possível carregar o resultado publicado.', error)
          setResultError('Não foi possível carregar o resultado agora.')
          return
        }
        setPublishedNumbers(data?.numbers ?? null)
        setResultStatus(data?.status ?? null)
      })
    return () => { active = false }
  }, [userRole])
  return (
    <div className="result-public">
      <header className="topbar result-topbar">
        <button className="brand-button" onClick={() => navigate('home')}><Brand /></button>
        <button className="account-button" onClick={() => navigate(userRole ? accountView : 'login')}><UserRound size={17} /> {userRole ? 'Minha conta' : 'Acessar minha conta'}</button>
      </header>
      <main className="result-hero">
        <span className="section-kicker">Nosso resultado</span>
        <h1>A espera termina<br />no grande sorteio.</h1>
        <Countdown drawDate={settings.drawDate} />
        <div className="official-numbers">
          {(publishedNumbers ?? [null, null, null, null, null, null]).map((number, index) => (
            <div key={index}><span>{number === null ? '--' : String(number).padStart(2, '0')}</span></div>
          ))}
        </div>
        <p className="result-message"><ShieldCheck size={18} /> {
          resultStatus === 'published'
            ? 'Resultado oficial validado e publicado.'
            : userRole === 'admin' && resultStatus === 'validated'
              ? 'Resultado conferido; falta confirmar a publicação.'
              : userRole === 'admin' && resultStatus === 'pending'
                ? 'Resultado salvo; falta conferir os jogos antes de publicar.'
                : resultError || 'Resultado oficial aguardando validação e publicação.'
        }</p>
        {userRole === 'admin' && resultStatus && resultStatus !== 'published' && (
          <button className="secondary-button result-settings-link" onClick={() => navigate('admin-settings')}>Continuar conferência em Configurações</button>
        )}
      </main>
    </div>
  )
}

function App() {
  const { route, navigate } = useRoute()
  const { role, ready, error } = useAuthRole()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [route])
  useEffect(() => {
    if (!ready) return
    const adminRoutes: View[] = ['admin', 'admin-participants', 'admin-games', 'admin-settings']
    const participantRoutes: View[] = ['participant', 'participant-games', 'participant-directory']
    if (route === 'login' && role) {
      navigate(role === 'admin' ? 'admin' : 'participant')
    } else if (adminRoutes.includes(route) && role !== 'admin') {
      navigate(role === 'participant' ? 'participant' : 'login')
    } else if (participantRoutes.includes(route) && !role) {
      navigate('login')
    } else if (participantRoutes.includes(route) && role === 'admin') {
      navigate('admin')
    }
  }, [navigate, ready, role, route])

  if (!ready) {
    return <div className="auth-loading">Restaurando sua sessão...</div>
  }
  if (route === 'login') return <Login navigate={navigate} sessionError={error} />
  if (route === 'participant' && role === 'participant') return <Participant navigate={navigate} />
  if (route === 'participant-games' && role === 'participant') return <ParticipantGames navigate={navigate} />
  if (route === 'participant-directory' && role === 'participant') return <ParticipantDirectory navigate={navigate} />
  if (route === 'admin' && role === 'admin') return <Admin navigate={navigate} />
  if (route === 'admin-participants' && role === 'admin') return <AdminParticipants navigate={navigate} />
  if (route === 'admin-games' && role === 'admin') return <AdminGames navigate={navigate} />
  if (route === 'admin-settings' && role === 'admin') return <AdminSettings navigate={navigate} />
  if (route === 'result') return <Result navigate={navigate} userRole={role} />
  return <PublicHome navigate={navigate} userRole={role} />
}

export default App
