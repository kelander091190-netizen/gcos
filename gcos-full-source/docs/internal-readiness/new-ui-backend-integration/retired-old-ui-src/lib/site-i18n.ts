export const SITE_LOCALES = ['zh', 'en', 'ja', 'ko', 'es'] as const;

export type SiteLocale = (typeof SITE_LOCALES)[number];

export interface SiteCopy {
  readonly label: string;
  readonly title: string;
  readonly subtitle: string;
  readonly ctaStart: string;
  readonly ctaLogin: string;
  readonly featuresTitle: string;
  readonly features: ReadonlyArray<{ readonly title: string; readonly body: string }>;
  readonly notice: string;
  readonly learnMore: string;
  readonly legalTitle: string;
}

export const SITE_COPY: Record<SiteLocale, SiteCopy> = {
  zh: {
    label: '简体中文',
    title: 'GCOS 全球创作者商业作业系统',
    subtitle: '把店铺、商品、订单、交付、身份合规与内部运营连接成一套可验证的工作流。',
    ctaStart: '创建商户工作区',
    ctaLogin: '登录工作台',
    featuresTitle: '一个系统，贯穿创作者经营全流程',
    features: [
      { title: '店铺与商品', body: '创建公开店铺，上架数字商品，维护品牌与页面。' },
      { title: '订单与交付', body: '通过 Buyer Session、Quote 与 Checkout 形成可审计的下单链路。' },
      { title: '身份与合规', body: '内部模拟 KYB/KYC/UBO 状态管理，不冒充真实第三方核验。' },
      { title: '运营与支持', body: '争议、工单、通知、审计与人工复核集中在后台处理。' },
    ],
    notice:
      '当前支付、身份核验与通知均为开发环境的模拟能力，不代表真实资金到账、真实身份核验或真实发送。',
    learnMore: '查看帮助中心',
    legalTitle: '政策与条款',
  },
  en: {
    label: 'English',
    title: 'GCOS Global Creator Commerce OS',
    subtitle:
      'Connect storefronts, products, orders, delivery, identity review and internal operations in one verifiable workflow.',
    ctaStart: 'Create merchant workspace',
    ctaLogin: 'Sign in to workspace',
    featuresTitle: 'One system across the creator commerce lifecycle',
    features: [
      {
        title: 'Store & products',
        body: 'Create a public storefront, publish digital products and maintain brand pages.',
      },
      {
        title: 'Orders & delivery',
        body: 'Use Buyer Session, Quote and Checkout to form an auditable order path.',
      },
      {
        title: 'Identity & compliance',
        body: 'Manage internal KYB/KYC/UBO review states without claiming real third-party verification.',
      },
      {
        title: 'Operations & support',
        body: 'Handle disputes, tickets, notifications, audit trails and manual review in one back office.',
      },
    ],
    notice:
      'Payments, identity verification and notifications are development-mode simulations. They do not represent real funds, real identity verification or real delivery.',
    learnMore: 'Open help center',
    legalTitle: 'Policies & terms',
  },
  ja: {
    label: '日本語',
    title: 'GCOS グローバルクリエイター商業オペレーションシステム',
    subtitle:
      '店舗、商品、注文、配信、本人確認、内部運用を一つの検証可能なワークフローに接続します。',
    ctaStart: '加盟店ワークスペースを作成',
    ctaLogin: 'ワークスペースにログイン',
    featuresTitle: 'クリエイター事業の全流れを一つのシステムで',
    features: [
      {
        title: '店舗と商品',
        body: '公開店舗を作成し、デジタル商品を掲載し、ブランドページを管理します。',
      },
      {
        title: '注文と配信',
        body: 'Buyer Session、Quote、Checkout により監査可能な注文経路を形成します。',
      },
      {
        title: '身分とコンプライアンス',
        body: '内部シミュレーションの KYB/KYC/UBO 状態を管理し、実第三者確認とは説明しません。',
      },
      {
        title: '運用とサポート',
        body: '異議申立て、チケット、通知、監査、手動レビューをバックオフィスで処理します。',
      },
    ],
    notice:
      '決済、本人確認、通知は開発環境のシミュレーションです。実際の資金、実際の確認、実際の送信を表しません。',
    learnMore: 'ヘルプセンターを見る',
    legalTitle: 'ポリシーと規約',
  },
  ko: {
    label: '한국어',
    title: 'GCOS 글로벌 크리에이터 상업 운영 시스템',
    subtitle:
      '스토어, 상품, 주문, 전달, 신원 심사, 내부 운영을 하나의 검증 가능한 워크플로로 연결합니다.',
    ctaStart: '머천트 워크스페이스 만들기',
    ctaLogin: '워크스페이스 로그인',
    featuresTitle: '크리에이터 비즈니스 전 과정을 하나의 시스템에서',
    features: [
      {
        title: '스토어와 상품',
        body: '공개 스토어를 만들고 디지털 상품을 게시하며 브랜드 페이지를 관리합니다.',
      },
      {
        title: '주문과 전달',
        body: 'Buyer Session, Quote, Checkout으로 감사 가능한 주문 경로를 만듭니다.',
      },
      {
        title: '신원과 컴플라이언스',
        body: '내부 시뮬레이션 KYB/KYC/UBO 상태를 관리하며 실제 제3자 확인으로 표시하지 않습니다.',
      },
      {
        title: '운영과 지원',
        body: '분쟁, 티켓, 알림, 감사, 수동 검토를 백오피스에서 처리합니다.',
      },
    ],
    notice:
      '결제, 신원 확인, 알림은 개발 환경 시뮬레이션입니다. 실제 자금, 실제 확인, 실제 발송을 의미하지 않습니다.',
    learnMore: '도움말 센터 보기',
    legalTitle: '정책 및 약관',
  },
  es: {
    label: 'Español',
    title: 'GCOS Sistema Operativo Comercial para Creadores',
    subtitle:
      'Conecta tiendas, productos, pedidos, entrega, revisión de identidad y operaciones internas en un flujo verificable.',
    ctaStart: 'Crear espacio de comercio',
    ctaLogin: 'Iniciar sesión',
    featuresTitle: 'Un sistema para todo el ciclo comercial del creador',
    features: [
      {
        title: 'Tienda y productos',
        body: 'Crea una tienda pública, publica productos digitales y administra páginas de marca.',
      },
      {
        title: 'Pedidos y entrega',
        body: 'Usa Buyer Session, Quote y Checkout para formar una ruta de pedido auditable.',
      },
      {
        title: 'Identidad y cumplimiento',
        body: 'Gestiona estados internos simulados de KYB/KYC/UBO sin afirmar verificación real de terceros.',
      },
      {
        title: 'Operaciones y soporte',
        body: 'Gestiona disputas, tickets, notificaciones, auditoría y revisión manual en el back office.',
      },
    ],
    notice:
      'Los pagos, la verificación de identidad y las notificaciones son simulaciones de desarrollo. No representan fondos reales ni verificaciones o envíos reales.',
    learnMore: 'Abrir centro de ayuda',
    legalTitle: 'Políticas y términos',
  },
};

export function isSiteLocale(value: string): value is SiteLocale {
  return (SITE_LOCALES as readonly string[]).includes(value);
}

export function getSiteCopy(locale: SiteLocale): SiteCopy {
  return SITE_COPY[locale];
}
