import type { SiteLocale } from './site-i18n';

export const LEGAL_DOCS = ['privacy', 'terms', 'refund', 'cookies'] as const;
export type LegalDoc = (typeof LEGAL_DOCS)[number];
export type InfoKey = LegalDoc | 'help' | 'faq' | 'contact';

export interface InfoSection {
  readonly heading: string;
  readonly body: string;
}

const titles: Record<SiteLocale, Record<InfoKey, string>> = {
  zh: {
    privacy: '隐私政策',
    terms: '服务条款',
    refund: '退款政策',
    cookies: 'Cookie 政策',
    help: '帮助中心',
    faq: '常见问题',
    contact: '联系我们',
  },
  en: {
    privacy: 'Privacy Policy',
    terms: 'Terms of Service',
    refund: 'Refund Policy',
    cookies: 'Cookie Policy',
    help: 'Help Center',
    faq: 'Frequently Asked Questions',
    contact: 'Contact Us',
  },
  ja: {
    privacy: 'プライバシーポリシー',
    terms: '利用規約',
    refund: '返金ポリシー',
    cookies: 'Cookie ポリシー',
    help: 'ヘルプセンター',
    faq: 'よくある質問',
    contact: 'お問い合わせ',
  },
  ko: {
    privacy: '개인정보 처리방침',
    terms: '이용약관',
    refund: '환불 정책',
    cookies: '쿠키 정책',
    help: '도움말 센터',
    faq: '자주 묻는 질문',
    contact: '문의하기',
  },
  es: {
    privacy: 'Política de Privacidad',
    terms: 'Términos del Servicio',
    refund: 'Política de Reembolsos',
    cookies: 'Política de Cookies',
    help: 'Centro de Ayuda',
    faq: 'Preguntas Frecuentes',
    contact: 'Contáctanos',
  },
};

const intros: Record<SiteLocale, string> = {
  zh: '以下说明适用于当前 GCOS 开发与验收环境。中文版本为权威文本，其他语言仅作阅读辅助。',
  en: 'The following terms apply to the current GCOS development and acceptance environment. The Chinese version is authoritative; other languages are reading aids.',
  ja: '以下は現在の GCOS 開発・検証環境に適用されます。中国語版が公式テキストであり、他言語は参考訳です。',
  ko: '아래 내용은 현재 GCOS 개발 및 검증 환경에 적용됩니다. 중국어 버전이 공식 문서이며 다른 언어는 참고용입니다.',
  es: 'Lo siguiente aplica al entorno actual de desarrollo y aceptación de GCOS. La versión china es el texto autorizado; los demás idiomas son ayudas de lectura.',
};

const legalSections: Record<SiteLocale, Record<LegalDoc, readonly InfoSection[]>> = {
  zh: {
    privacy: [
      {
        heading: '收集的数据',
        body: 'GCOS 保存账户、店铺、商品、订单、买家会话、内部身份审核记录、审计日志与明确标记的服务商模拟证据元数据。平台不宣称已收集真实第三方身份核验结果。',
      },
      {
        heading: '身份资料',
        body: '身份资料接口记录对象元数据、SHA-256、大小、内容类型与访问审计；不提供真实文件下载、批量导出或第三方验证。上传内容必须遵循最小必要原则。',
      },
      {
        heading: '访问控制',
        body: '商户侧数据通过服务端会话解析租户；平台侧操作通过角色权限与审计记录约束。租户边界和行级安全策略由数据库与服务端共同保证。',
      },
      {
        heading: '留存与删除',
        body: '订单、审计和审核历史按 append-only 语义保留；删除请求仅记录生命周期意图，不代表物理删除已发生。真实留存策略须在正式合规评审后另行确定。',
      },
    ],
    terms: [
      {
        heading: '服务性质',
        body: 'GCOS 当前提供创作者经营工作流、内部模拟支付、内部模拟身份审核和运营管理功能。它不是银行、支付机构、托管钱包或资金结算网络。',
      },
      {
        heading: '用户责任',
        body: '商户必须保证商品、服务、店铺资料、身份资料和交付内容合法真实；不得使用平台进行欺诈、洗钱、虚假交易、侵权或规避监管的活动。',
      },
      {
        heading: '模拟能力',
        body: '所有 Mock Payment、内部模拟审核和 Noop 通知均明确标记，不代表真实资金、真实身份核验或真实消息发送。',
      },
      {
        heading: '服务变更',
        body: '平台可以在不破坏冻结业务语义的前提下调整界面和内部实现；涉及真实资金、真实身份核验或生产部署的能力必须另行授权。',
      },
    ],
    refund: [
      {
        heading: '适用范围',
        body: '本政策说明 GCOS 当前开发环境中的退款流程语义。当前系统不发生真实扣款、真实退款、真实结算或真实商户打款。',
      },
      {
        heading: '申请与证据',
        body: '退款必须基于订单自身的权威 Binding、支付事件摘要、金额币种一致性与租户一致性证据。证据不足、跨租户、摘要不匹配时必须 fail-closed。',
      },
      {
        heading: '审核与状态',
        body: '退款状态由服务端状态机推进，平台人工操作记录审计。买家界面只展示与当前权威状态一致的信息，不伪造资金结果。',
      },
      {
        heading: '数字商品',
        body: '数字商品和服务的退款处理遵循已批准的业务规则，不改变 Financial Ledger v1 的 observation-only 语义。',
      },
    ],
    cookies: [
      {
        heading: '本地存储',
        body: 'GCOS 使用浏览器本地存储保存主题偏好、买家会话引用与订单访问凭证等必要状态。平台不声明存在广告追踪或第三方分析 Cookie。',
      },
      {
        heading: '会话安全',
        body: 'Quote token 只在内存中短暂保存，不写入 URL、日志或持久化 Cookie；Checkout 使用 CSRF token、Idempotency-Key 与 Buyer Session 校验。',
      },
      {
        heading: '用户控制',
        body: '清除浏览器本地存储会移除主题、会话和页面缓存状态，可能导致正在进行的操作需要重新登录或重新确认订单。',
      },
    ],
  },
  en: {
    privacy: [
      {
        heading: 'Data we store',
        body: 'GCOS stores accounts, stores, products, orders, buyer sessions, internal identity review records, audit logs and clearly marked mock provider evidence metadata. It does not claim to hold real third-party identity verification results.',
      },
      {
        heading: 'Identity documents',
        body: 'Identity document interfaces record object metadata, SHA-256, size, content type and access audits. They do not provide real downloads, bulk export or third-party verification.',
      },
      {
        heading: 'Access control',
        body: 'Merchant data is scoped by server-resolved sessions; platform actions are constrained by role permissions and audit records. Tenant boundaries and row-level security are enforced jointly by the server and database.',
      },
      {
        heading: 'Retention and deletion',
        body: 'Orders, audits and review history are append-only. Deletion requests record lifecycle intent only and do not imply physical deletion. Real retention policy requires separate compliance review.',
      },
    ],
    terms: [
      {
        heading: 'Nature of service',
        body: 'GCOS currently provides creator commerce workflows, internal simulated payments, internal simulated identity review and operations tooling. It is not a bank, payment institution, custodial wallet or settlement network.',
      },
      {
        heading: 'User responsibilities',
        body: 'Merchants must ensure products, services, store information, identity information and delivery content are lawful and accurate. Prohibited uses include fraud, money laundering, fake transactions, infringement and regulatory evasion.',
      },
      {
        heading: 'Simulation boundary',
        body: 'All Mock Payment flows, internal simulated reviews and Noop notifications are clearly marked. They do not represent real funds, real identity verification or real message delivery.',
      },
      {
        heading: 'Service changes',
        body: 'The platform may adjust UI and internal implementation without breaking frozen business semantics. Real funds, real identity verification and production deployment require separate authorization.',
      },
    ],
    refund: [
      {
        heading: 'Scope',
        body: 'This policy describes refund semantics in the current GCOS development environment. No real charge, refund, settlement or merchant payout occurs.',
      },
      {
        heading: 'Requests and evidence',
        body: 'A refund must rely on the order-owned authoritative binding, payment event digest, amount/currency consistency and tenant consistency. Missing, cross-tenant or mismatched evidence must fail closed.',
      },
      {
        heading: 'Review and state',
        body: 'Refund state is advanced by a server-side state machine and manual platform actions are audited. Buyer screens only display authoritative state and never fabricate fund results.',
      },
      {
        heading: 'Digital goods',
        body: 'Refund handling for digital goods and services follows approved business rules and does not change the observation-only semantics of Financial Ledger v1.',
      },
    ],
    cookies: [
      {
        heading: 'Local storage',
        body: 'GCOS uses browser local storage for necessary state such as theme preference, buyer session reference and order access tokens. No advertising or third-party analytics cookies are claimed.',
      },
      {
        heading: 'Session safety',
        body: 'Quote tokens are held in memory only and are never written to URLs, logs or persistent cookies. Checkout uses CSRF tokens, Idempotency-Key and Buyer Session validation.',
      },
      {
        heading: 'User control',
        body: 'Clearing browser local storage removes theme, session and cached page state, which may require signing in again or reconfirming an in-progress order.',
      },
    ],
  },
  ja: {
    privacy: [
      {
        heading: '保存するデータ',
        body: 'GCOS はアカウント、店舗、商品、注文、購入者セッション、内部身分審査記録、監査ログ、明示的にラベル付けされたモック事業者証拠メタデータを保存します。実第三者確認結果を保持するとは説明しません。',
      },
      {
        heading: '身分書類',
        body: '身分書類インターフェースはオブジェクトメタデータ、SHA-256、サイズ、内容タイプ、アクセス監査を記録します。実ダウンロード、一括エクスポート、第三者確認は提供しません。',
      },
      {
        heading: 'アクセス制御',
        body: '加盟店データはサーバー側セッションでテナントを解決し、プラットフォーム操作は権限と監査で制約します。テナント境界はサーバーと DB の両方で守ります。',
      },
      {
        heading: '保持と削除',
        body: '注文、監査、審査履歴は append-only です。削除要求はライフサイクル上の意思を記録するだけで、物理削除を意味しません。',
      },
    ],
    terms: [
      {
        heading: 'サービスの性質',
        body: 'GCOS は現在、クリエイター向け商業ワークフロー、内部模擬決済、内部模擬身分審査、運用機能を提供します。銀行、決済機関、預かりウォレット、決済ネットワークではありません。',
      },
      {
        heading: '利用者の責任',
        body: '加盟店は商品、サービス、店舗情報、身分情報、配信内容が合法で正確であることを保証してください。詐欺、マネーロンダリング、架空取引、権利侵害、規制回避への利用は禁止です。',
      },
      {
        heading: '模擬機能',
        body: 'Mock Payment、内部模擬審査、Noop 通知はすべて明示的にラベル付けされ、実資金、実身分確認、実送信を表しません。',
      },
      {
        heading: 'サービス変更',
        body: '凍結済み業務意味を壊さない範囲で UI と内部実装は調整できます。実資金、実身分確認、本番展開には別途承認が必要です。',
      },
    ],
    refund: [
      {
        heading: '適用範囲',
        body: '本ポリシーは現在の開発環境における返金意味を説明します。実際の課金、返金、決済、加盟店振込は発生しません。',
      },
      {
        heading: '申請と証拠',
        body: '返金は注文自身の権威ある Binding、支払イベント摘要、金額通貨一致、テナント一致を根拠にします。証拠不足、別テナント、不一致は fail-closed です。',
      },
      {
        heading: '審査と状態',
        body: '返金状態はサーバー側状態機械で進み、手動操作は監査されます。購入者画面は権威状態のみ表示し、資金結果を捏造しません。',
      },
      {
        heading: 'デジタル商品',
        body: 'デジタル商品とサービスの返金は承認済み業務ルールに従い、Financial Ledger v1 の observation-only 意味を変更しません。',
      },
    ],
    cookies: [
      {
        heading: 'ローカルストレージ',
        body: 'GCOS はテーマ設定、購入者セッション参照、注文アクセストークンなどの必要状態をブラウザーローカルストレージに保存します。広告トラッキングや第三者分析 Cookie は使用しません。',
      },
      {
        heading: 'セッション安全',
        body: 'Quote トークンはメモリ内のみに保持し、URL、ログ、永続 Cookie には書き込みません。Checkout は CSRF、Idempotency-Key、Buyer Session で検証します。',
      },
      {
        heading: 'ユーザー制御',
        body: 'ローカルストレージを消去するとテーマ、セッション、キャッシュ状態が削除され、再ログインや注文再確認が必要になる場合があります。',
      },
    ],
  },
  ko: {
    privacy: [
      {
        heading: '저장하는 데이터',
        body: 'GCOS는 계정, 스토어, 상품, 주문, 구매자 세션, 내부 신원 검토 기록, 감사 로그, 명확히 표시된 목업 사업자 증거 메타데이터를 저장합니다. 실제 제3자 신원 확인 결과를 보유한다고 주장하지 않습니다.',
      },
      {
        heading: '신원 문서',
        body: '신원 문서 인터페이스는 객체 메타데이터, SHA-256, 크기, 콘텐츠 유형, 접근 감사를 기록합니다. 실제 다운로드, 대량 내보내기, 제3자 확인은 제공하지 않습니다.',
      },
      {
        heading: '접근 제어',
        body: '가맹점 데이터는 서버 세션으로 테넌트를 확인하고, 플랫폼 작업은 권한과 감사로 제한합니다. 테넌트 경계는 서버와 DB가 함께 지킵니다.',
      },
      {
        heading: '보관과 삭제',
        body: '주문, 감사, 검토 이력은 append-only입니다. 삭제 요청은 수명주기 의도만 기록하며 물리 삭제를 의미하지 않습니다.',
      },
    ],
    terms: [
      {
        heading: '서비스 성격',
        body: 'GCOS는 현재 크리에이터 상업 워크플로, 내부 모의 결제, 내부 모의 신원 검토, 운영 기능을 제공합니다. 은행, 결제기관, 예치 지갑, 정산 네트워크가 아닙니다.',
      },
      {
        heading: '사용자 책임',
        body: '가맹점은 상품, 서비스, 스토어 정보, 신원 정보, 전달 내용이 합법적이고 정확함을 보장해야 합니다. 사기, 자금세탁, 허위거래, 권리침해, 규제 회피에 사용할 수 없습니다.',
      },
      {
        heading: '모의 기능',
        body: '모든 Mock Payment, 내부 모의 검토, Noop 알림은 명확히 표시되며 실제 자금, 실제 신원 확인, 실제 발송을 의미하지 않습니다.',
      },
      {
        heading: '서비스 변경',
        body: '동결된 업무 의미를 훼손하지 않는 범위에서 UI와 내부 구현은 조정될 수 있습니다. 실제 자금, 실제 신원 확인, 운영 배포는 별도 승인이 필요합니다.',
      },
    ],
    refund: [
      {
        heading: '적용 범위',
        body: '본 정책은 현재 개발 환경의 환불 의미를 설명합니다. 실제 청구, 환불, 정산, 가맹점 송금은 발생하지 않습니다.',
      },
      {
        heading: '요청과 증거',
        body: '환불은 주문 자체의 권위 있는 Binding, 결제 이벤트 다이제스트, 금액·통화 일치, 테넌트 일치를 근거로 해야 합니다. 증거 부족, 교차 테넌트, 불일치는 fail-closed입니다.',
      },
      {
        heading: '검토와 상태',
        body: '환불 상태는 서버 상태 머신으로 진행되며 수동 작업은 감사됩니다. 구매자 화면은 권위 상태만 표시하고 자금 결과를 조작하지 않습니다.',
      },
      {
        heading: '디지털 상품',
        body: '디지털 상품과 서비스의 환불은 승인된 업무 규칙을 따르며 Financial Ledger v1의 observation-only 의미를 변경하지 않습니다.',
      },
    ],
    cookies: [
      {
        heading: '로컬 저장소',
        body: 'GCOS는 테마 설정, 구매자 세션 참조, 주문 접근 토큰 등 필요한 상태를 브라우저 로컬 저장소에 보관합니다. 광고 추적이나 제3자 분석 쿠키는 사용하지 않습니다.',
      },
      {
        heading: '세션 안전',
        body: 'Quote 토큰은 메모리에만 보관하며 URL, 로그, 영속 쿠키에 기록하지 않습니다. Checkout은 CSRF, Idempotency-Key, Buyer Session으로 검증합니다.',
      },
      {
        heading: '사용자 제어',
        body: '로컬 저장소를 지우면 테마, 세션, 페이지 캐시 상태가 제거되어 재로그인이나 주문 재확인이 필요할 수 있습니다.',
      },
    ],
  },
  es: {
    privacy: [
      {
        heading: 'Datos que almacenamos',
        body: 'GCOS almacena cuentas, tiendas, productos, pedidos, sesiones de comprador, registros internos de revisión de identidad, auditorías y metadatos de evidencia simulada claramente etiquetados. No afirma conservar resultados reales de verificación de terceros.',
      },
      {
        heading: 'Documentos de identidad',
        body: 'Las interfaces de documentos registran metadatos, SHA-256, tamaño, tipo de contenido y auditoría de acceso. No ofrecen descargas reales, exportación masiva ni verificación de terceros.',
      },
      {
        heading: 'Control de acceso',
        body: 'Los datos de comercio se limitan mediante sesiones resueltas por el servidor; las acciones de plataforma están sujetas a permisos y auditoría. El servidor y la base de datos aplican conjuntamente el aislamiento por inquilino.',
      },
      {
        heading: 'Retención y eliminación',
        body: 'Pedidos, auditorías e historial de revisión son append-only. Una solicitud de eliminación registra una intención de ciclo de vida y no implica borrado físico.',
      },
    ],
    terms: [
      {
        heading: 'Naturaleza del servicio',
        body: 'GCOS ofrece actualmente flujos comerciales para creadores, pagos simulados internos, revisión de identidad simulada interna y herramientas de operación. No es un banco, institución de pago, monedero de custodia ni red de liquidación.',
      },
      {
        heading: 'Responsabilidades del usuario',
        body: 'El comercio debe garantizar que productos, servicios, datos de tienda, identidad y entrega sean lícitos y exactos. Se prohíben fraude, lavado de dinero, transacciones falsas, infracción y evasión regulatoria.',
      },
      {
        heading: 'Límite de simulación',
        body: 'Todos los flujos de Mock Payment, revisiones simuladas internas y notificaciones Noop están etiquetados. No representan fondos reales ni verificaciones o envíos reales.',
      },
      {
        heading: 'Cambios del servicio',
        body: 'La plataforma puede ajustar interfaz e implementación interna sin romper la semántica congelada. Los fondos reales, la verificación real y el despliegue de producción requieren autorización separada.',
      },
    ],
    refund: [
      {
        heading: 'Alcance',
        body: 'Esta política describe la semántica de reembolsos en el entorno actual de desarrollo. No se producen cargos, reembolsos, liquidaciones ni pagos a comercio reales.',
      },
      {
        heading: 'Solicitudes y evidencia',
        body: 'Un reembolso debe basarse en el binding autoritativo de la orden, el digest del evento de pago y la coherencia de importe, divisa e inquilino. La evidencia ausente o inconsistente debe fallar cerrada.',
      },
      {
        heading: 'Revisión y estado',
        body: 'El estado de reembolso avanza mediante una máquina de estados del servidor y las acciones manuales se auditan. La interfaz del comprador solo muestra el estado autoritativo.',
      },
      {
        heading: 'Bienes digitales',
        body: 'El tratamiento de reembolsos de bienes y servicios digitales sigue las reglas aprobadas y no cambia la semántica observation-only de Financial Ledger v1.',
      },
    ],
    cookies: [
      {
        heading: 'Almacenamiento local',
        body: 'GCOS usa almacenamiento local del navegador para estados necesarios como tema, referencia de sesión del comprador y token de acceso a pedidos. No se declaran cookies publicitarias ni de analítica de terceros.',
      },
      {
        heading: 'Seguridad de sesión',
        body: 'Los tokens Quote se mantienen solo en memoria y nunca se escriben en URLs, registros ni cookies persistentes. Checkout usa CSRF, Idempotency-Key y Buyer Session.',
      },
      {
        heading: 'Control del usuario',
        body: 'Borrar el almacenamiento local elimina tema, sesión y estado en caché; es posible que sea necesario iniciar sesión de nuevo o reconfirmar un pedido.',
      },
    ],
  },
};

const helpSections: Record<
  SiteLocale,
  Record<'help' | 'faq' | 'contact', readonly InfoSection[]>
> = {
  zh: {
    help: [
      {
        heading: '商户入门',
        body: '注册账户后进入商户工作区，依次完成店铺设置、商品发布、Website Builder 页面发布和身份资料提交。',
      },
      {
        heading: '买家下单',
        body: '买家从公开店铺进入商品详情，通过 Buyer Session 与 Checkout 链路创建订单，再进入模拟支付页完成开发流程。',
      },
      {
        heading: '履约与交付',
        body: '数字商品交付与数字服务履约由服务端状态驱动；商户可在订单与服务履约页面查看状态并记录处理动作。',
      },
      {
        heading: '客服支持',
        body: '订单争议和客服工单均通过服务端 API 记录，平台后台负责人工复核。所有结果明确标记为内部模拟运营流程。',
      },
    ],
    faq: [
      {
        heading: '这是真实支付吗？',
        body: '不是。当前所有支付均为 Mock Payment，只用于开发与验收，不发生真实扣款、退款或结算。',
      },
      {
        heading: '身份审核是第三方 KYC/KYB 吗？',
        body: '不是。当前为 PLATFORM_INTERNAL_SIMULATION，Provider verification 明确为 NOT_PERFORMED。',
      },
      {
        heading: '为什么某些导航项是锁定状态？',
        body: '锁定项代表生产 API、合规能力或 Provider 能力尚未开放；平台不会用无效按钮或假数据冒充已完成功能。',
      },
      {
        heading: '商户余额可以提现吗？',
        body: '不可以。GCOS 当前不创建商户可提现余额，也不是资金托管方或钱包。',
      },
    ],
    contact: [
      {
        heading: '站内客服工单',
        body: '请通过站内客服工单提交问题：买家可使用 /support/new，商户可在后台“客服工单”中创建与跟进。',
      },
      {
        heading: '订单争议',
        body: '与具体订单相关的问题请从订单详情进入争议入口，以便系统自动绑定订单上下文与证据链。',
      },
      {
        heading: '平台运营',
        body: '平台运营人员请在平台后台处理工单、争议、身份复核与审计记录；所有操作均记录服务端权限校验与审计。',
      },
    ],
  },
  en: {
    help: [
      {
        heading: 'Merchant onboarding',
        body: 'After registering, open the merchant workspace and complete store setup, product publication, Website Builder publishing and identity submission.',
      },
      {
        heading: 'Buyer checkout',
        body: 'Buyers open a public store, select a product, create an order through Buyer Session and Checkout, then complete the development-only mock payment flow.',
      },
      {
        heading: 'Fulfillment and delivery',
        body: 'Digital delivery and service fulfillment are driven by server state; merchants can inspect status and record actions in the order and fulfillment screens.',
      },
      {
        heading: 'Support',
        body: 'Disputes and support tickets are recorded through server APIs and reviewed manually in the platform console. Results are labeled as internal simulations.',
      },
    ],
    faq: [
      {
        heading: 'Is this a real payment?',
        body: 'No. All payments are Mock Payment for development and acceptance only; no real charge, refund or settlement occurs.',
      },
      {
        heading: 'Is identity review real third-party KYC/KYB?',
        body: 'No. It is PLATFORM_INTERNAL_SIMULATION and provider verification is explicitly NOT_PERFORMED.',
      },
      {
        heading: 'Why are some navigation items locked?',
        body: 'Locked items represent production APIs, compliance capabilities or Provider features that are not open. The platform does not present fake buttons or data as complete.',
      },
      {
        heading: 'Can merchants withdraw a balance?',
        body: 'No. GCOS does not create withdrawable merchant balances and is not a custodian or wallet.',
      },
    ],
    contact: [
      {
        heading: 'Support tickets',
        body: 'Use the in-app support ticket flow: buyers can open /support/new; merchants can create and follow tickets in the merchant console.',
      },
      {
        heading: 'Order disputes',
        body: 'For order-specific issues, enter the dispute flow from the order detail page so the system binds order context and evidence automatically.',
      },
      {
        heading: 'Platform operations',
        body: 'Platform operators handle tickets, disputes, identity review and audit records in the platform console, with server-side permission checks and audit trails.',
      },
    ],
  },
  ja: {
    help: [
      {
        heading: '加盟店の始め方',
        body: '登録後、加盟店ワークスペースで店舗設定、商品公開、Website Builder のページ公開、身分資料提出を順に行います。',
      },
      {
        heading: '購入者の注文',
        body: '購入者は公開店舗から商品詳細を開き、Buyer Session と Checkout で注文を作成し、開発用の模擬決済を行います。',
      },
      {
        heading: '履约と配信',
        body: 'デジタル配信とサービス履约はサーバー状態で進み、注文ページと履约ページで状態確認と操作記録ができます。',
      },
      {
        heading: 'サポート',
        body: '異議申立てとチケットはサーバー API で記録され、プラットフォーム后台で手動レビューします。結果は内部模擬と明示されます。',
      },
    ],
    faq: [
      {
        heading: 'これは実決済ですか？',
        body: '違います。すべて Mock Payment であり、開発・検証専用で実課金、実返金、実決済は発生しません。',
      },
      {
        heading: '実第三者 KYC/KYB ですか？',
        body: '違います。PLATFORM_INTERNAL_SIMULATION であり、provider verification は NOT_PERFORMED です。',
      },
      {
        heading: 'なぜ一部ナビがロックされていますか？',
        body: '本番 API、コンプライアンス、Provider 能力が未開放のためです。無効なボタンや偽データで完了を装いません。',
      },
      {
        heading: '加盟店残高は出金できますか？',
        body: 'できません。GCOS は出金可能残高を作成せず、預かりウォレットでもありません。',
      },
    ],
    contact: [
      {
        heading: '站内チケット',
        body: '購入者は /support/new、加盟店は后台の「客服工单」からチケットを作成・追跡してください。',
      },
      {
        heading: '注文異議',
        body: '注文固有の問題は注文詳細から異議申立てへ進み、注文文脈と証拠を自動バインドしてください。',
      },
      {
        heading: 'プラットフォーム運用',
        body: '運営担当は后台でチケット、異議、身分复核、監査を処理し、すべてサーバー権限確認と監査が記録されます。',
      },
    ],
  },
  ko: {
    help: [
      {
        heading: '가맹점 시작',
        body: '등록 후 가맹점 워크스페이스에서 스토어 설정, 상품 게시, Website Builder 페이지 발행, 신원 제출을 순서대로 완료합니다.',
      },
      {
        heading: '구매자 주문',
        body: '구매자는 공개 스토어에서 상품을 열고 Buyer Session과 Checkout으로 주문한 뒤 개발용 모의 결제를 진행합니다.',
      },
      {
        heading: '이행과 전달',
        body: '디지털 전달과 서비스 이행은 서버 상태로 진행되며 주문과 이행 화면에서 상태와 작업 기록을 확인할 수 있습니다.',
      },
      {
        heading: '고객 지원',
        body: '분쟁과 티켓은 서버 API로 기록되고 플랫폼 콘솔에서 수동 검토됩니다. 결과는 내부 모의로 표시됩니다.',
      },
    ],
    faq: [
      {
        heading: '실제 결제인가요?',
        body: '아닙니다. 모든 결제는 개발·검증용 Mock Payment이며 실제 청구, 환불, 정산이 발생하지 않습니다.',
      },
      {
        heading: '실제 제3자 KYC/KYB인가요?',
        body: '아닙니다. PLATFORM_INTERNAL_SIMULATION이며 provider verification은 NOT_PERFORMED입니다.',
      },
      {
        heading: '일부 메뉴가 잠긴 이유는?',
        body: '운영 API, 컴플라이언스, Provider 역량이 아직 열리지 않았기 때문입니다. 무효 버튼이나 가짜 데이터로 완성된 것처럼 보이지 않습니다.',
      },
      {
        heading: '가맹점 잔액을 출금할 수 있나요?',
        body: '할 수 없습니다. GCOS는 출금 가능 잔액을 만들지 않으며 예치 지갑이 아닙니다.',
      },
    ],
    contact: [
      {
        heading: '站内 티켓',
        body: '구매자는 /support/new, 가맹점은 콘솔의 “客服工单”에서 티켓을 만들고 추적하세요.',
      },
      {
        heading: '주문 분쟁',
        body: '주문 관련 문제는 주문 상세에서 분쟁 절차로 들어가 주문 문맥과 증거가 자동 연결되도록 하세요.',
      },
      {
        heading: '플랫폼 운영',
        body: '운영 담당자는 콘솔에서 티켓, 분쟁, 신원 검토, 감사를 처리하며 모든 작업은 서버 권한 검증과 감사 기록이 남습니다.',
      },
    ],
  },
  es: {
    help: [
      {
        heading: 'Alta de comercio',
        body: 'Tras registrarse, abra el espacio de comercio y complete configuración de tienda, publicación de productos, publicación en Website Builder y envío de identidad.',
      },
      {
        heading: 'Compra del comprador',
        body: 'El comprador abre una tienda pública, selecciona un producto, crea un pedido mediante Buyer Session y Checkout y completa el flujo de pago simulado de desarrollo.',
      },
      {
        heading: 'Cumplimiento y entrega',
        body: 'La entrega digital y el cumplimiento de servicios se rigen por estado del servidor; el comercio puede revisar estados y registrar acciones en las pantallas de pedidos y cumplimiento.',
      },
      {
        heading: 'Soporte',
        body: 'Disputas y tickets se registran mediante APIs del servidor y se revisan manualmente en la consola de plataforma. Los resultados se etiquetan como simulación interna.',
      },
    ],
    faq: [
      {
        heading: '¿Es un pago real?',
        body: 'No. Todos los pagos son Mock Payment solo para desarrollo y aceptación; no hay cargos, reembolsos ni liquidaciones reales.',
      },
      {
        heading: '¿Es KYC/KYB real de terceros?',
        body: 'No. Es PLATFORM_INTERNAL_SIMULATION y provider verification está marcado explícitamente como NOT_PERFORMED.',
      },
      {
        heading: '¿Por qué hay elementos bloqueados?',
        body: 'Representan APIs de producción, capacidades de cumplimiento o Provider aún no abiertas. La plataforma no muestra botones ni datos falsos como funcionales.',
      },
      {
        heading: '¿Puede retirarse un saldo de comercio?',
        body: 'No. GCOS no crea saldos retirables y no es un custodio ni monedero.',
      },
    ],
    contact: [
      {
        heading: 'Tickets internos',
        body: 'Use el flujo de tickets integrado: compradores pueden abrir /support/new; comercios pueden crear y seguir tickets en la consola.',
      },
      {
        heading: 'Disputas de pedido',
        body: 'Para incidencias de un pedido, entre al flujo de disputa desde el detalle del pedido para vincular automáticamente contexto y evidencia.',
      },
      {
        heading: 'Operación de plataforma',
        body: 'Los operadores gestionan tickets, disputas, revisión de identidad y auditoría en la consola, con verificación de permisos y audit trails del servidor.',
      },
    ],
  },
};

export function getInfoTitle(locale: SiteLocale, key: InfoKey): string {
  return titles[locale][key];
}

export function getInfoIntro(locale: SiteLocale): string {
  return intros[locale];
}

export function getLegalSections(locale: SiteLocale, doc: LegalDoc): readonly InfoSection[] {
  return legalSections[locale][doc];
}

export function getHelpSections(
  locale: SiteLocale,
  key: 'help' | 'faq' | 'contact',
): readonly InfoSection[] {
  return helpSections[locale][key];
}

export function isLegalDoc(value: string): value is LegalDoc {
  return (LEGAL_DOCS as readonly string[]).includes(value);
}
