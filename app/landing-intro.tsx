'use client';
const steps=[
 {title:'OKX 계정 준비',text:'OKX 가입 후 회원 UID를 확인합니다.'},
 {title:'AIR GRID 가입',text:'추천코드와 UID를 등록하고 이메일을 인증합니다.'},
 {title:'봇 요청 및 연결',text:'마이페이지에서 Demo API를 연결하고 관리자에게 운용 요청을 보냅니다.'},
];
const features=[
 {symbol:'▤',title:'회원별 전략 관리',text:'관리자가 거래 방향, 가격 구간, Grid 수, TP/SL을 회원별로 관리합니다.'},
 {symbol:'⌁',title:'희망수익률과 투자금',text:'회원의 월간 목표와 투자금을 등록하고 시작·중지를 요청할 수 있습니다.'},
 {symbol:'▦',title:'Demo 잔액 및 상태 조회',text:'연결된 Worker가 확인한 잔액과 봇 상태를 웹에서 확인합니다.'}
];
const bars=[{top:58,h:18,up:true},{top:48,h:24,up:true},{top:57,h:19,up:false},{top:44,h:26,up:true},{top:35,h:22,up:true},{top:45,h:21,up:false},{top:30,h:26,up:true},{top:37,h:19,up:false},{top:23,h:26,up:true},{top:39,h:18,up:false},{top:31,h:23,up:true},{top:46,h:20,up:false},{top:35,h:17,up:true}];
export default function LandingIntro({onJoin}:{onJoin:()=>void}){
 return <section className="air-intro" aria-label="AIR GRID 소개">
 <div className="air-intro-copy"><div className="air-demo-label"><i/> OKX NATIVE GRID · DEMO</div><h2>그리드 봇 운용을<br/><em>한곳에서.</em></h2><p>OKX Native Futures Grid Bot을 기반으로<br className="air-desktop-break"/> 회원별 전략 설정부터 운용 요청, 잔액 확인까지.</p><button type="button" className="air-hero-join" onClick={onJoin}>AIR GRID 시작하기 <span aria-hidden="true">↗</span></button></div>
 <div className="air-strategy-card" aria-label="그리드 전략 설명용 예시, 실제 시세 아님"><div className="air-strategy-header"><div className="air-strategy-pair"><span className="air-gold-icon">Au</span><div><strong>XAU / USDT</strong><small>Futures Grid · 전략 예시</small></div></div><span className="air-strategy-mode">DEMO</span></div>
 <div className="air-chart" aria-hidden="true"><div className="air-chart-band"/><span className="air-chart-label upper">상단 구간</span><span className="air-chart-label lower">하단 구간</span><div className="air-chart-bars">{bars.map((b,i)=><span className={'air-candle '+(b.up?'up':'down')} key={i} style={{top:b.top+'%',height:b.h+'%',left:(i*7.2+3)+'%'}}/>)}</div><i className="air-grid-line line-one"/><i className="air-grid-line line-two"/><i className="air-grid-line line-three"/></div>
 <div className="air-strategy-footer"><span><i/> 가격 구간 내 그리드 운용</span><small>설명용 그래픽 · 실제 시세 아님</small></div></div>
 </section>
}
export function LandingFeatures(){
 return <><section id="features" className="air-features" aria-labelledby="air-features-title"><div className="air-section-heading"><h2 id="air-features-title">운용에 필요한 기능</h2><p>회원과 관리자의 역할을 명확하게 구분합니다.</p></div><div className="air-feature-grid">{features.map(f=><article key={f.title} className="air-feature"><span aria-hidden="true">{f.symbol}</span><h3>{f.title}</h3><p>{f.text}</p></article>)}</div></section>
 <section id="connect" className="air-connect" aria-labelledby="air-connect-title"><h2 id="air-connect-title">AIR GRID 이용 방법</h2><ol>{steps.map(s=><li key={s.title}><strong>{s.title}</strong><p>{s.text}</p></li>)}</ol><p className="air-risk-note">현재 서비스는 Demo 검증 환경입니다. 실거래는 차단되며 희망수익률은 실제 수익을 보장하지 않습니다.</p></section></>;
}

