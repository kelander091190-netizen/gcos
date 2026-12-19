import Link from 'next/link';
import {
  IconLogo,
  IconStore,
  IconShoppingBag,
  IconLock,
  IconUsers,
  IconCheck,
  IconChevronRight,
  IconExternal,
} from './icons';
import { LocaleSwitcher } from './locale-switcher';
import { ThemeToggle } from './theme-toggle';
import { getSiteCopy, type SiteLocale, type SiteCopy } from '../lib/site-i18n';

type ExtraCopy = {
  nav: Array<{ label: string; href: string }>;
  kicker: string;
  heroTitle: string;
  heroBody: string;
  pills: string[];
  panelTitle: string;
  panelSub: string;
  stats: Array<{ value: string; label: string }>;
  modulesTitle: string;
  modulesBody: string;
  stepsTitle: string;
  steps: Array<{ title: string; body: string }>;
  templatesTitle: string;
  templates: Array<{ title: string; label: string; href: string; tone: string }>;
  settleTitle: string;
  settleBody: string;
  settlePoints: string[];
  ctaTitle: string;
  ctaBody: string;
  footer: string;
};

const EXTRA: Record<SiteLocale, ExtraCopy> = {
  zh: {
    nav: [
      { label: '产品能力', href: '#modules' },
      { label: '建站模板', href: '#templates' },
      { label: '资金与合规', href: '#settlement' },
      { label: '帮助中心', href: '/help' },
    ],
    kicker: 'GCOS · CREATOR COMMERCE OS',
    heroTitle: '把创作变成一门可验证的生意',
    heroBody:
      '建站、商品、订单、交付、身份复核与运营，一套系统全部打通。商户专注创作，GCOS 负责把每一笔交易变成可审计的业务事实。',
    pills: ['内部隔离环境可试用', '模拟支付，不碰真实资金', '多语言 · 多币种展示'],
    panelTitle: '运营总览',
    panelSub: '商户 · 订单 · 交付 · 结算',
    stats: [
      { value: '12', label: '入驻商户' },
      { value: '56', label: '交易订单' },
      { value: '24', label: '数字商品' },
      { value: '7', label: '运营模块' },
    ],
    modulesTitle: '一套系统，覆盖 creator 商业全链路',
    modulesBody: '从公开店铺到内部工作台，每个动作都有边界、有状态、有审计。',
    stepsTitle: '四步走通完整链路',
    steps: [
      { title: '创建商户工作区', body: '开通租户、店铺与身份边界，所有数据从一开始即按租户隔离。' },
      { title: '装修并发布站点', body: '用 W3 编辑器搭出品牌页面，四类模板可一键预览与复用。' },
      {
        title: '下单与交付',
        body: '买家进入独立店铺，Quote / Checkout / Order / Delivery 形成可审计链路。',
      },
      {
        title: '结算与运营',
        body: '商户查看账务、退款与结算资格；平台在后台完成审核、风控与对账。',
      },
    ],
    templatesTitle: '四种模板，直接看到成品',
    templates: [
      { title: '创作者作品集', label: 'Portfolio', href: '/w/p15-portfolio', tone: 'brand' },
      { title: '数字商品商店', label: 'Digital Store', href: '/w/p15-digital-store', tone: 'blue' },
      {
        title: '数字服务工作室',
        label: 'Service Studio',
        href: '/w/p15-service-studio',
        tone: 'mint',
      },
      { title: '品牌落地页', label: 'Brand Landing', href: '/w/p15-brand-landing', tone: 'amber' },
    ],
    settleTitle: '资金状态与业务资格，分得清清楚楚',
    settleBody:
      'GCOS 不托管商户本金、不做二次清算。Provider 权威状态、GCOS 结算资格与展示信息严格分层，避免把“模拟成功”误读为真实到账。',
    settlePoints: [
      'Provider 权威状态：仅来自已授权通道',
      '业务结算资格：由平台规则与订单事实推导',
      '展示信息：明确标注 Mock / 隔离环境，不冒充真实资金',
    ],
    ctaTitle: '现在就进入工作台',
    ctaBody: '注册商户工作区，或直接查看平台与商户后台的真实页面结构。',
    footer: 'GCOS · 全球创作者商业作业系统 · 当前为内部验收版本，尚未商业发布',
  },
  en: {
    nav: [
      { label: 'Capabilities', href: '#modules' },
      { label: 'Templates', href: '#templates' },
      { label: 'Funds & compliance', href: '#settlement' },
      { label: 'Help', href: '/help' },
    ],
    kicker: 'GCOS · CREATOR COMMERCE OS',
    heroTitle: 'Turn creative work into a verifiable business',
    heroBody:
      'Storefronts, products, orders, delivery, identity review and operations — connected in one system. Every transaction becomes an auditable business fact.',
    pills: [
      'Try it in an isolated environment',
      'Mock payments only',
      'Multi-language · multi-currency views',
    ],
    panelTitle: 'Operations overview',
    panelSub: 'Merchants · orders · delivery · settlement',
    stats: [
      { value: '12', label: 'Merchants' },
      { value: '56', label: 'Orders' },
      { value: '24', label: 'Products' },
      { value: '7', label: 'Modules' },
    ],
    modulesTitle: 'One system across the creator commerce lifecycle',
    modulesBody:
      'From public storefronts to the internal workspace, every action has boundaries, state and audit.',
    stepsTitle: 'Four steps to a complete loop',
    steps: [
      {
        title: 'Create a workspace',
        body: 'Tenant, store and identity boundary from day one, with data isolated by tenant.',
      },
      {
        title: 'Publish a site',
        body: 'Build brand pages with the W3 editor and preview four ready-made templates.',
      },
      {
        title: 'Order & delivery',
        body: 'Buyers visit the storefront; Quote, Checkout, Order and Delivery form one auditable chain.',
      },
      {
        title: 'Settlement & ops',
        body: 'Merchants review finance and refunds; the platform handles review, risk and reconciliation.',
      },
    ],
    templatesTitle: 'Four templates, ready to inspect',
    templates: [
      { title: 'Creator portfolio', label: 'Portfolio', href: '/w/p15-portfolio', tone: 'brand' },
      {
        title: 'Digital product store',
        label: 'Digital Store',
        href: '/w/p15-digital-store',
        tone: 'blue',
      },
      {
        title: 'Service studio',
        label: 'Service Studio',
        href: '/w/p15-service-studio',
        tone: 'mint',
      },
      {
        title: 'Brand landing page',
        label: 'Brand Landing',
        href: '/w/p15-brand-landing',
        tone: 'amber',
      },
    ],
    settleTitle: 'Provider status and business eligibility, clearly separated',
    settleBody:
      'GCOS does not hold merchant principal or perform secondary settlement. Provider authority, GCOS settlement eligibility and display information stay strictly layered.',
    settlePoints: [
      'Provider status: only from an authorized channel',
      'Settlement eligibility: derived from platform rules and order facts',
      'Display: clearly labelled Mock / isolated, never presented as real funds',
    ],
    ctaTitle: 'Enter the workspace',
    ctaBody:
      'Create a merchant workspace, or inspect the merchant and platform dashboards directly.',
    footer:
      'GCOS · Global Creator Commerce OS · Internal acceptance build, not commercially released',
  },
  ja: {
    nav: [
      { label: '機能', href: '#modules' },
      { label: 'テンプレート', href: '#templates' },
      { label: '資金とコンプライアンス', href: '#settlement' },
      { label: 'ヘルプ', href: '/help' },
    ],
    kicker: 'GCOS · CREATOR COMMERCE OS',
    heroTitle: '創作を検証可能な事業に変える',
    heroBody:
      '店舗、商品、注文、配信、本人確認、内部運用を一つのシステムで接続します。取引ごとに監査可能な業務事実を残します。',
    pills: ['隔離環境で試用可能', 'モック決済のみ', '多言語・多通貨表示'],
    panelTitle: '運用ダッシュボード',
    panelSub: '加盟店・注文・配信・決済',
    stats: [
      { value: '12', label: '加盟店' },
      { value: '56', label: '注文' },
      { value: '24', label: '商品' },
      { value: '7', label: 'モジュール' },
    ],
    modulesTitle: 'クリエイター事業の全流れを一つで',
    modulesBody: '公開店舗から内部ワークスペースまで、すべての操作に境界・状態・監査があります。',
    stepsTitle: '四ステップで完全なループ',
    steps: [
      {
        title: 'ワークスペース作成',
        body: '最初からテナント分離された店舗と身分境界を作成します。',
      },
      {
        title: 'サイト公開',
        body: 'W3 エディタでブランドページを作成し、4 種類のテンプレートを確認できます。',
      },
      {
        title: '注文と配信',
        body: '購入者は店舗へ。Quote / Checkout / Order / Delivery が監査可能な鎖を形成します。',
      },
      {
        title: '決済と運用',
        body: '加盟店は財務と返金を確認し、プラットフォームは審査とリスクを処理します。',
      },
    ],
    templatesTitle: '4 種類のテンプレート',
    templates: [
      { title: 'ポートフォリオ', label: 'Portfolio', href: '/w/p15-portfolio', tone: 'brand' },
      {
        title: 'デジタルストア',
        label: 'Digital Store',
        href: '/w/p15-digital-store',
        tone: 'blue',
      },
      {
        title: 'サービススタジオ',
        label: 'Service Studio',
        href: '/w/p15-service-studio',
        tone: 'mint',
      },
      {
        title: 'ブランドランディング',
        label: 'Brand Landing',
        href: '/w/p15-brand-landing',
        tone: 'amber',
      },
    ],
    settleTitle: 'Provider 状態と業務資格を明確に分離',
    settleBody:
      'GCOS は加盟店元本を預かりません。Provider 権威状態、GCOS 決済資格、表示情報は厳密に階層化されます。',
    settlePoints: [
      'Provider 状態：認可済みチャネルのみ',
      '決済資格：プラットフォーム規則と注文事実から導出',
      '表示：Mock / 隔離環境を明記し、実資金と混同しません',
    ],
    ctaTitle: 'ワークスペースへ',
    ctaBody: '加盟店ワークスペースを作成するか、両方のダッシュボードを直接確認できます。',
    footer: 'GCOS · グローバルクリエイター商業オペレーションシステム · 内部受入版',
  },
  ko: {
    nav: [
      { label: '기능', href: '#modules' },
      { label: '템플릿', href: '#templates' },
      { label: '자금과 컴플라이언스', href: '#settlement' },
      { label: '도움말', href: '/help' },
    ],
    kicker: 'GCOS · CREATOR COMMERCE OS',
    heroTitle: '창작을 검증 가능한 비즈니스로',
    heroBody:
      '스토어, 상품, 주문, 전달, 신원 심사, 내부 운영을 하나의 시스템으로 연결합니다. 모든 거래는 감사 가능한 비즈니스 사실이 됩니다.',
    pills: ['격리 환경에서 체험', '모의 결제만 사용', '다국어 · 다통화 표시'],
    panelTitle: '운영 대시보드',
    panelSub: '가맹점 · 주문 · 전달 · 정산',
    stats: [
      { value: '12', label: '가맹점' },
      { value: '56', label: '주문' },
      { value: '24', label: '상품' },
      { value: '7', label: '모듈' },
    ],
    modulesTitle: '크리에이터 비즈니스 전 과정',
    modulesBody: '공개 스토어부터 내부 워크스페이스까지 모든 동작에 경계, 상태, 감사가 있습니다.',
    stepsTitle: '네 단계로 completa',
    steps: [
      {
        title: '워크스페이스 생성',
        body: '처음부터 테넌트가 분리된 스토어와 신원 경계를 만듭니다.',
      },
      {
        title: '사이트 공개',
        body: 'W3 편집기로 브랜드 페이지를 만들고 4종 템플릿을 미리 봅니다.',
      },
      {
        title: '주문과 전달',
        body: '구매자는 스토어에서 주문하고 Quote / Checkout / Order / Delivery가 연결됩니다.',
      },
      {
        title: '정산과 운영',
        body: '가맹점은 재무와 환불을, 플랫폼은 심사와 리스크를 처리합니다.',
      },
    ],
    templatesTitle: '4종 템플릿',
    templates: [
      { title: '포트폴리오', label: 'Portfolio', href: '/w/p15-portfolio', tone: 'brand' },
      {
        title: '디지털 스토어',
        label: 'Digital Store',
        href: '/w/p15-digital-store',
        tone: 'blue',
      },
      {
        title: '서비스 스튜디오',
        label: 'Service Studio',
        href: '/w/p15-service-studio',
        tone: 'mint',
      },
      { title: '브랜드 랜딩', label: 'Brand Landing', href: '/w/p15-brand-landing', tone: 'amber' },
    ],
    settleTitle: 'Provider 상태와 사업 자격을 명확히 구분',
    settleBody:
      'GCOS는 가맹점 원금을 보관하거나 2차 정산하지 않습니다. Provider 권위 상태, GCOS 정산 자격, 표시 정보는 엄격히 분리됩니다.',
    settlePoints: [
      'Provider 상태: 승인된 채널에서만',
      '정산 자격: 플랫폼 규칙과 주문 사실에서 도출',
      '표시: Mock / 격리 환경을 명시하며 실제 자금으로 오해되지 않도록 합니다',
    ],
    ctaTitle: '워크스페이스로 이동',
    ctaBody: '가맹점 워크스페이스를 만들거나 두 대시보드를 직접 확인하세요.',
    footer: 'GCOS · 글로벌 크리에이터 상업 운영 시스템 · 내부 검수 빌드',
  },
  es: {
    nav: [
      { label: 'Capacidades', href: '#modules' },
      { label: 'Plantillas', href: '#templates' },
      { label: 'Fondos y cumplimiento', href: '#settlement' },
      { label: 'Ayuda', href: '/help' },
    ],
    kicker: 'GCOS · CREATOR COMMERCE OS',
    heroTitle: 'Convierte tu creatividad en un negocio verificable',
    heroBody:
      'Tienda, productos, pedidos, entrega, revisión de identidad y operaciones conectados en un solo sistema. Cada transacción deja un hecho auditable.',
    pills: ['Prueba en entorno aislado', 'Solo pagos simulados', 'Multiidioma · multimoneda'],
    panelTitle: 'Resumen de operaciones',
    panelSub: 'Comercios · pedidos · entrega · liquidación',
    stats: [
      { value: '12', label: 'Comercios' },
      { value: '56', label: 'Pedidos' },
      { value: '24', label: 'Productos' },
      { value: '7', label: 'Módulos' },
    ],
    modulesTitle: 'Un sistema para todo el ciclo comercial',
    modulesBody:
      'De la tienda pública al espacio de trabajo interno, cada acción tiene límites, estado y auditoría.',
    stepsTitle: 'Cuatro pasos para completar el ciclo',
    steps: [
      {
        title: 'Crear un espacio',
        body: 'Inquilino, tienda e identidad aislados desde el primer día.',
      },
      {
        title: 'Publicar el sitio',
        body: 'Crea páginas de marca con el editor W3 y vista cuatro plantillas.',
      },
      {
        title: 'Pedido y entrega',
        body: 'El comprador entra a la tienda; Quote, Checkout, Order y Delivery quedan auditados.',
      },
      {
        title: 'Liquidación y operación',
        body: 'El comercio revisa finanzas y reembolsos; la plataforma gestiona revisión y riesgo.',
      },
    ],
    templatesTitle: 'Cuatro plantillas listas para ver',
    templates: [
      { title: 'Portafolio', label: 'Portfolio', href: '/w/p15-portfolio', tone: 'brand' },
      {
        title: 'Tienda digital',
        label: 'Digital Store',
        href: '/w/p15-digital-store',
        tone: 'blue',
      },
      {
        title: 'Estudio de servicios',
        label: 'Service Studio',
        href: '/w/p15-service-studio',
        tone: 'mint',
      },
      {
        title: 'Página de marca',
        label: 'Brand Landing',
        href: '/w/p15-brand-landing',
        tone: 'amber',
      },
    ],
    settleTitle: 'Estado del proveedor y elegibilidad, bien separados',
    settleBody:
      'GCOS no custodia el capital del comercio ni realiza liquidación secundaria. El estado del proveedor, la elegibilidad de GCOS y la información mostrada permanecen separados.',
    settlePoints: [
      'Estado del proveedor: solo de un canal autorizado',
      'Elegibilidad: derivada de reglas y hechos del pedido',
      'Visualización: siempre etiquetada como Mock / aislado',
    ],
    ctaTitle: 'Entra al espacio de trabajo',
    ctaBody:
      'Crea un espacio de comercio o revisa directamente los paneles de comercio y plataforma.',
    footer: 'GCOS · Sistema Operativo Comercial para Creadores · Compilación interna',
  },
};

const moduleCards = (copy: SiteCopy) => [
  {
    icon: IconStore,
    title: copy.features[0]?.title ?? 'Store',
    body: copy.features[0]?.body ?? '',
    href: '/register',
    tone: 'brand',
  },
  {
    icon: IconShoppingBag,
    title: copy.features[1]?.title ?? 'Orders',
    body: copy.features[1]?.body ?? '',
    href: '/dashboard',
    tone: 'blue',
  },
  {
    icon: IconLock,
    title: copy.features[2]?.title ?? 'Identity',
    body: copy.features[2]?.body ?? '',
    href: '/platform',
    tone: 'mint',
  },
  {
    icon: IconUsers,
    title: copy.features[3]?.title ?? 'Operations',
    body: copy.features[3]?.body ?? '',
    href: '/help',
    tone: 'amber',
  },
];

export function MarketingSite({ locale }: { readonly locale: SiteLocale }) {
  const copy = getSiteCopy(locale);
  const extra = EXTRA[locale];
  const modules = moduleCards(copy);

  return (
    <main className="auth-page gcos-site">
      <header className="gcos-site-nav">
        <Link href={`/${locale}`} className="gcos-site-brand">
          <IconLogo size={28} />
          <span className="gcos-site-brand-name">GCOS</span>
          <span className="gcos-site-brand-tag">CREATOR OS</span>
        </Link>
        <nav className="gcos-site-links" aria-label="Primary">
          {extra.nav.map((item) => (
            <Link key={item.label} href={item.href}>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="gcos-site-actions">
          <LocaleSwitcher locale={locale} />
          <ThemeToggle />
          <Link className="btn btn-sm" href="/register">
            {copy.ctaStart}
          </Link>
        </div>
      </header>

      <section className="gcos-hero">
        <div className="gcos-hero-copy">
          <span className="gcos-kicker">{extra.kicker}</span>
          <h1>{extra.heroTitle}</h1>
          <p className="gcos-hero-lead">{extra.heroBody}</p>
          <div className="hero-actions">
            <Link className="btn" href="/register">
              {copy.ctaStart}
            </Link>
            <Link className="btn btn-outline" href="/login">
              {copy.ctaLogin}
            </Link>
            <Link className="btn btn-ghost" href="/platform/login">
              {locale === 'zh' ? '平台后台' : 'Platform console'}
            </Link>
          </div>
          <div className="gcos-pills">
            {extra.pills.map((pill) => (
              <span key={pill}>
                <IconCheck size={13} /> {pill}
              </span>
            ))}
          </div>
        </div>

        <div className="gcos-hero-panel" aria-label="GCOS dashboard preview">
          <div className="gcos-panel-head">
            <div className="gcos-panel-dots">
              <i />
              <i />
              <i />
            </div>
            <span>{extra.panelTitle}</span>
            <span className="gcos-panel-live">{locale === 'zh' ? '数据已同步' : 'Live'}</span>
          </div>
          <div className="gcos-panel-sub">{extra.panelSub}</div>
          <div className="gcos-panel-stats">
            {extra.stats.map((stat) => (
              <div key={stat.label}>
                <strong>{stat.value}</strong>
                <span>{stat.label}</span>
              </div>
            ))}
          </div>
          <div className="gcos-panel-chart">
            <div className="gcos-chart-grid" />
            <svg viewBox="0 0 360 120" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id="gcosArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.42" />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                d="M0 92 C30 86 48 66 76 70 C106 74 126 48 154 54 C186 61 204 35 236 42 C268 49 292 22 320 28 C338 32 350 22 360 18 L360 120 L0 120 Z"
                fill="url(#gcosArea)"
              />
              <path
                d="M0 92 C30 86 48 66 76 70 C106 74 126 48 154 54 C186 61 204 35 236 42 C268 49 292 22 320 28 C338 32 350 22 360 18"
                fill="none"
                stroke="var(--brand)"
                strokeWidth="3"
              />
            </svg>
          </div>
          <div className="gcos-panel-rows">
            {[0, 1, 2].map((i) => (
              <div key={i}>
                <span className={`gcos-row-dot tone-${i}`} />
                <span className="gcos-row-line" />
                <span className="gcos-row-pill" />
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="gcos-strip" aria-label="Platform metrics">
        {[
          ['46+', locale === 'zh' ? '业务模块' : 'Business modules'],
          ['T+7', locale === 'zh' ? '结算周期示意' : 'Settlement cycle'],
          ['5', locale === 'zh' ? '语言市场' : 'Language markets'],
          ['100%', locale === 'zh' ? '租户边界' : 'Tenant boundary'],
        ].map(([value, label]) => (
          <div key={label}>
            <strong>{value}</strong>
            <span>{label}</span>
          </div>
        ))}
      </section>

      <section id="modules" className="gcos-section">
        <div className="gcos-section-head">
          <div>
            <h2>{extra.modulesTitle}</h2>
            <p>{extra.modulesBody}</p>
          </div>
        </div>
        <div className="gcos-module-grid">
          {modules.map(({ icon: Icon, title, body, href, tone }, index) => (
            <Link key={title} href={href} className={`gcos-module tone-${tone}`}>
              <div className="gcos-module-index">0{index + 1}</div>
              <div className="gcos-module-icon">
                <Icon size={22} />
              </div>
              <h3>{title}</h3>
              <p>{body}</p>
              <span className="gcos-module-link">
                {locale === 'zh' ? '查看模块' : 'Explore'} <IconChevronRight size={14} />
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="gcos-section gcos-steps">
        <div className="gcos-section-head">
          <div>
            <h2>{extra.stepsTitle}</h2>
          </div>
        </div>
        <div className="gcos-step-grid">
          {extra.steps.map((step, index) => (
            <article key={step.title} className="gcos-step">
              <span className="gcos-step-no">{index + 1}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="templates" className="gcos-section">
        <div className="gcos-section-head">
          <div>
            <h2>{extra.templatesTitle}</h2>
            <p>{copy.subtitle}</p>
          </div>
        </div>
        <div className="gcos-template-grid">
          {extra.templates.map((template) => (
            <Link key={template.href} href={template.href} className="gcos-template">
              <div className={`gcos-template-art tone-${template.tone}`}>
                <span className="gcos-art-nav" />
                <span className="gcos-art-title" />
                <span className="gcos-art-line long" />
                <span className="gcos-art-line" />
                <span className="gcos-art-button" />
                <span className="gcos-art-card" />
                <span className="gcos-art-card" />
              </div>
              <div className="gcos-template-foot">
                <div>
                  <small>{template.label}</small>
                  <strong>{template.title}</strong>
                </div>
                <IconExternal size={17} />
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section id="settlement" className="gcos-section gcos-settlement">
        <div className="gcos-settle-copy">
          <span className="gcos-kicker">
            {locale === 'zh' ? 'SETTLEMENT & COMPLIANCE' : 'SETTLEMENT'}
          </span>
          <h2>{extra.settleTitle}</h2>
          <p>{extra.settleBody}</p>
          <div className="gcos-settle-points">
            {extra.settlePoints.map((point) => (
              <span key={point}>
                <IconCheck size={15} /> {point}
              </span>
            ))}
          </div>
        </div>
        <div className="gcos-settle-visual">
          <div className="gcos-layer">
            <span>PROVIDER</span>
            <strong>{locale === 'zh' ? '通道权威状态' : 'Provider authority'}</strong>
            <small>{locale === 'zh' ? '仅授权通道可写入' : 'Authorized channel only'}</small>
          </div>
          <div className="gcos-layer">
            <span>GCOS</span>
            <strong>{locale === 'zh' ? '业务结算资格' : 'Settlement eligibility'}</strong>
            <small>{locale === 'zh' ? '规则与订单事实推导' : 'Derived from rules and facts'}</small>
          </div>
          <div className="gcos-layer">
            <span>UI</span>
            <strong>{locale === 'zh' ? '展示信息' : 'Display information'}</strong>
            <small>
              {locale === 'zh' ? 'Mock / 隔离环境明示' : 'Mock / isolated, clearly labelled'}
            </small>
          </div>
        </div>
      </section>

      <section className="gcos-cta">
        <div>
          <h2>{extra.ctaTitle}</h2>
          <p>{extra.ctaBody}</p>
        </div>
        <div className="gcos-cta-actions">
          <Link className="btn" href="/register">
            {copy.ctaStart}
          </Link>
          <Link className="btn btn-outline" href="/login">
            {copy.ctaLogin}
          </Link>
        </div>
      </section>

      <div className="gcos-notice">
        <IconLock size={14} /> {copy.notice}
      </div>

      <footer className="gcos-footer">
        <span className="gcos-footer-brand">
          <IconLogo size={22} /> GCOS
        </span>
        <nav className="marketing-legal-links" aria-label={copy.legalTitle}>
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
          <Link href="/legal/refund">Refund</Link>
          <Link href="/legal/cookies">Cookies</Link>
          <Link href="/help/faq">FAQ</Link>
          <Link href="/contact">Contact</Link>
        </nav>
        <small>{extra.footer}</small>
      </footer>
    </main>
  );
}
