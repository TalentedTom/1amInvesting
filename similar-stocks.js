// Specific business lines can span several index industries. Order closer
// substitutes first. Each line is English | Chinese | website listings.
(function (root) {
    'use strict';
    const lines = `
Payment card networks|银行卡支付网络|V MA AXP
Card issuers|信用卡发卡机构|AXP COF SYF JPM C BAC
Merchant payments|商户支付|GPN FISV XYZ PYPL CPAY
Banking software|银行软件|FIS JKHY FISV
Digital consumer finance|数字消费金融|NU BAJFINANCE.NS COF SYF
Large US banks|美国大型银行|JPM BAC WFC C USB PNC TFC
Canadian banks|加拿大银行|RY.TO TD.TO BMO.TO BNS.TO CM.TO NA.TO
Australian banks|澳大利亚银行|CBA.AX WBC.AX NAB.AX ANZ.AX
Mainland Chinese banks|中国内地银行|1398.HK 0939.HK 1288.HK 3988.HK 3328.HK 1658.HK
Chinese commercial banks|中国商业银行|600036.SH 601166.SH 600000.SH 601998.SH 3328.HK 2388.HK
Japanese banks|日本银行|8306.T 8316.T 8411.T 7182.T
Singapore banks|新加坡银行|D05.SI O39.SI U11.SI
Indian banks|印度银行|HDFCBANK.NS ICICIBANK.NS KOTAKBANK.NS 532215.BO SBIN.NS
Gulf banks|海湾地区银行|1120.SR 1180.SR KFH.KW FAB.AE EMIRATESNBD.AE QNBK.QA
British banking|英国银行业|LLOY.L NWG.L BARC.L HSBA.L STAN.L
Asia-focused banking|亚洲银行业务|HSBA.L STAN.L 2388.HK D05.SI
French banks|法国银行|BNP.PA ACA.PA GLE.PA
European commercial banks|欧洲商业银行|INGA.AS KBC.BR EBS.VI UCG.MI ISP.MI DBK.DE SBER.ME
Spanish banks|西班牙银行|SAN.MC BBVA.MC CABK.MC
Latin American banking|拉美银行业务|ITUB4.SA NU SAN.MC BBVA.MC BPAC11.SA
Nordic banks|北欧银行|NDA-FI.HE DNB.OL SWED-A.ST
Investment banking|投资银行|GS MS UBSG.SW DBK.DE MQG.AX BPAC11.SA 600030.SH
Retail brokerage|零售证券经纪|SCHW IBKR HOOD RJF
Digital asset exposure|数字资产敞口|COIN MSTR HOOD
Securities exchanges|证券交易所|NDAQ ICE 0388.HK DB1.DE 544937.BO LSEG.L
Derivatives exchanges|衍生品交易所|CME CBOE ICE DB1.DE
Credit ratings|信用评级|MCO SPGI
Financial data & indices|金融数据与指数|MSCI SPGI LSEG.L FDS MCO
Professional data & analytics|专业数据与分析|REL.L TRI VRSK EFX IT FICO
Mortgage lending|住房贷款|RKT WFC JPM BAC
Investor services|证券服务|BR STT BNY NTRS
Alternative assets|另类资产管理|BX KKR APO ARES BAM.TO BN.TO
Asset management|资产管理|BLK TROW BEN IVZ AMP
Diversified holdings|多元化控股|BRK.B INVE-A.ST IHC.AE 0267.HK VIC.VN FFH.TO
Technology investment holdings|科技投资控股|9984.T PRX.AS 402340.KS
Japanese trading houses|日本综合商社|8001.T 8031.T 8058.T 8002.T 8053.T
Life insurance|人寿保险|MFC.TO GWO.TO MET PRU AFL 1299.HK LICI.NS 2628.HK
Asian insurance|亚洲保险|1299.HK 2628.HK 601318.SH 2881.TW 1339.HK 2328.HK
Property & casualty insurance|财产与意外保险|CB TRV HIG 8766.T 8725.T 2328.HK FFH.TO
Multiline insurance|综合保险|ALV.DE CS.PA ZURN.SW G.MI AIG L
Reinsurance|再保险|MUV2.DE SREN.SW EG ACGL
Memory chips|存储芯片|MU SKHY 000660.KS 005930.KS 688825.SH 2408.TW 2344.TW
Specialty memory|利基型存储芯片|2337.TW 2344.TW 3006.TW 603986.SH 3986.HK 300223.SZ
Flash memory|闪存|SNDK 285A.T 005930.KS MU SKHY 000660.KS 301308.SZ
Solid-state storage|固态存储|301666.SZ 301308.SZ SNDK 285A.T P
Hard drives|机械硬盘|STX WDC
Enterprise storage|企业存储|NTAP P HPE DELL
AI accelerators|人工智能加速芯片|NVDA AMD CBRS 688256.SH 688041.SH INTC
Server processors|服务器处理器|AMD INTC ARM 688041.SH
Custom silicon & interconnects|定制芯片与互连|AVGO MRVL CRDO ALAB 688008.SH
Mobile & wireless chips|移动与无线芯片|QCOM 2454.TW SWKS AVGO SYNA
Analog & embedded chips|模拟与嵌入式芯片|TXN ADI MCHP NXPI STM ON 300223.SZ
Power semiconductors|功率半导体|NVTS WOLF ON MPWR STM
RF & optical chips|射频与光通信芯片|MTSI SMTC SIVE.ST 688498.SSE SWKS
Chip foundries|晶圆代工|TSM GFS 0981.HK TSEM XFAB 3105.TW
Chip fabrication equipment|晶圆制造设备|AMAT LRCX 002371.SZ 688012.SH 688072.SH ACMR 688120.SH ASML
Epitaxy equipment|外延设备|AIXA.DE ALRIB AMAT
Semiconductor metrology|半导体检测|KLAC 6830.TWO 3563.TW
Advanced packaging equipment|先进封装设备|BESI.AS AMAT SHMD
Chipmaking materials|半导体材料|Q 4063.T 002409.SZ 300666.SZ 688596.SH SOI.PA
Semiconductor substrates|半导体衬底|SOI.PA IQE.L AXTI 002428.SZ 600330.SH 4063.T
Fab equipment & components|晶圆厂设备与零部件|688409.SH 688596.SH 002371.SZ AMAT
Chip assembly & testing|芯片封装测试|AMKR 3711.TW 600584.SH 3264.TWO 6257.TW 6451.TW 3374.TW
Chip test equipment|芯片测试设备|TER AEHR FORM 6510.TWO 6515.TW
Chip design software|芯片设计软件|CDNS SNPS
Circuit boards & substrates|电路板与封装基板|3037.TW 3189.TW 8046.TW ATS.VI 002938.SZ 002384.SZ 009150.KS
Circuit board production|电路板生产|SHMD LPK.DE 3563.TW
PCB materials|印制电路板材料|1888.HK 603186.SH 1303.TW
Passive components|被动元件|009150.KS 6981.T 000636.SZ 2492.TW 002484.SZ 300408.SZ 300285.SZ
Connectors & cables|连接器与线缆|APH TEL 8147.TWO 002475.SZ 300136.SZ
Electronics assembly|电子制造服务|JBL FLEX CLS 2317.TW 601138.SH 002475.SZ FN
Device components|电子设备零部件|6805.TW 002384.SZ 002475.SZ 300136.SZ
Display panels|显示面板|000725.SZ 2409.TW 005930.KS
Optical transceivers|光模块|AAOI 300308.SZ 300502.SZ 4977.TW 6166.HK COHR LITE
Optical components|光学元件|COHR LITE FN 300394.SZ 3363.TWO 600363.SH 688498.SSE
Photonic integration|光子集成|POET LWLG SIVE.ST COHR 300394.SZ
Fiber optics|光纤通信|GLW 6869.HK CIEN NOK
Imaging optics|成像光学|688010.SH 6789.TW 7741.T 3374.TW
Network equipment|网络设备|ANET CSCO UI NOK CIEN FFIV
Network testing|网络测试|VIAV KEYS
Cloud GPU capacity|云端 GPU 算力|NBIS CRWV IREN APLD BRUN SHAZ 3896.HK
Social platforms|社交平台|META RDDT 0700.HK GOOGL
Cloud platforms|云计算平台|MSFT AMZN GOOGL ORCL BABA 3896.HK
Generative AI platforms|生成式人工智能平台|ANT GOOGL MSFT META
Servers & computing systems|服务器与计算系统|SMCI DELL HPE PENG 000938.SZ OSS
Personal computers|个人电脑|HPQ DELL AAPL
Smartphones|智能手机|AAPL 005930.KS 1810.HK
Network security|网络安全|PANW CRWD FTNT ZS NET OKTA
Edge networking|边缘网络|NET AKAM FFIV
Identity verification|身份验证|MITK OKTA
Enterprise workflow software|企业流程软件|NOW CRM WDAY SAP.DE ORCL
Business analytics|商业数据分析|SNOW PLTR DDOG ORCL
Design software|设计软件|ADSK PTC ADBE
Business communications|企业通信软件|FIVN TWLO CRM
IT services & consulting|信息技术服务与咨询|ACN CTSH INFY.NS TCS.NS IBM 6702.T 6701.T
Online commerce|电商平台|AMZN BABA PDD MELI SE SHOP EBAY
Delivery platforms|即时配送平台|DASH CART 3690.HK UBER
Video games|电子游戏|TTWO RBLX 7974.T 6758.T 9999.HK 0700.HK
Streaming media|流媒体|NFLX DIS SPOT SKYD
Telecom operators|电信运营商|T VZ TMUS DTE.DE ORA.PA SCMN.SW AMXB.MX
Asian mobile networks|亚洲移动通信|0941.HK 0728.HK 9432.T 9433.T 9434.T Z74.SI BHARTIARTL.NS JPL.NS
Middle East telecom|中东电信|7010.SR ETISALAT.AE
Satellite communications|卫星通信|ASTS SPCX ECHO FTC.L
Launch & satellite systems|航天发射与卫星系统|RKLB SPCX PL
Aircraft manufacturing|飞机制造|BA AIR.PA
Aerospace components|航空零部件|HEI TDG HWM RTX SAF.PA RR.L GE
Defense systems|国防装备|LMT NOC RTX BA.L RHM.DE GD LHX 7011.T
Defense technology|国防科技|AVEX EOS.AX PNG.V TDY LHX
Security & surveillance|安防监控|002415.SZ AXON MSI
Lidar|激光雷达|OUST AEVA
Industrial sensing|工业传感|CGNX 6861.T 300007.SZ M7U.DE KEYS
Automation & controls|自动化与控制|ROK EMR ABBN SIE.DE 6503.T 6501.T
Electrical distribution|配电设备|ETN SU.PA ABBN HUBB HPS-A.TO
Power electronics|电力电子|VICR 2308.TW DELTA.BK MPWR
Data center cooling|数据中心散热|VRT MOD 3017.TW 2308.TW AAON
Heating & cooling|暖通空调|CARR TT LII JCI AAON MOD
Access systems|门禁系统|ALLE ASSA-B.ST
Industrial motion & drives|工业传动|RRX PH ABBN ROK
Industrial compressors|工业压缩机|ATCO-A.ST IR
Power generation equipment|发电设备|GEV ENR.DE 7011.T GNRC EROC
Stationary power|固定式供电|BE FCEL EROC GNRC
Battery manufacturers|电池制造|300750.SZ 373220.KS AMPX ENS 1211.HK
Grid energy storage|电网储能|FLNC NRGV TSLA 300750.SZ
Solar power equipment|太阳能设备|FSLR SHLS
Grid & utilities|电网与公用事业|NG.L EOAN.DE AEP EXC SRE ATO
Power utilities|电力公用事业|ENEL.MI IBE.MC ELE.MC ENGI.PA RWE.DE 600900.SH NEE
Power producers|发电企业|VST NRG CEG RWE.DE
Automakers|汽车制造|7203.T 7267.T 005380.KS F GM MARUTI.NS INE101A01026
Electric vehicles|电动汽车|TSLA 1211.HK 1810.HK
Luxury cars|豪华汽车|P911.DE RACE.MI
Vehicle electronics|汽车电子|APTV BB NXPI STM
Auto parts retail|汽车配件零售|AZO ORLY GPC
Trucks & engines|卡车与发动机|PCAR VOLV-B.ST CMI
Farm equipment|农业机械|DE INE101A01026
Cruises|邮轮|RCL CCL NCLH VIK
Online travel|在线旅行|BKNG EXPE ABNB
Hotels|酒店|MAR HLT
Freight & logistics|货运物流|DSV.CO DHL.DE FDX UPS CHRW EXPD
Ports & shipping|港口与航运|ADANIPORTS.NS MAERSK-B.CO
Transport infrastructure|交通基础设施|FER DG.PA AENA.MC
Infrastructure engineering|基础设施工程|LT.NS DG.PA J PWR
Freight rail|铁路货运|CNR.TO CP.TO UNP CSX NSC
Oil majors|综合油气|XOM CVX SHEL.L TTE.PA BP.L ENI.MI EQNR.OL
Oil & gas production|油气生产|2222.SR PETR4.SA 0857.HK 0883.HK KMGZ.KZ LKOH.ME EQNR.OL
Canadian oil production|加拿大石油生产|CNQ.TO SU.TO CVE.TO IMO.TO
Refining & fuels|炼油与燃料|VLO MPC PSX 0386.HK DANGREF.LG RELIANCE.NS
Oilfield services & equipment|油田服务与设备|SLB BKR HAL 002353.SZ
Pipelines|油气管道|ENB.TO TRP.TO EPD MPLX ET KMI WMB
Natural gas & LNG|天然气与液化天然气|LNG ADNOCGAS.AE EQT EXE
Mining|矿业|BHP.AX RIO.L AAL.L GLEN.L 1211.SR 1088.HK
Copper miners|铜矿开采|FCX SCCO GMEXICOB.MX 601899.SH
Gold miners|黄金开采|NEM ABX.TO AEM 601899.SH
Precious metal royalties|贵金属特许权与流协议|FNV.TO WPM.TO
Steelmakers|钢铁制造|NUE STLD MT.AS
Construction materials|建筑材料|HOLN.SW CRH MLM VMC
Industrial gases|工业气体|LIN APD AI.PA
Chemical producers|化工生产|BAS.DE DOW LYB 1303.TW
Crop inputs|农业投入品|CF BAYN.DE 1211.SR
Flavors & fragrances|香精香料|IFF GIVN.SW
Coatings|涂料|PPG SHW
Waste collection|废物处理|WCN RSG WM
Water services & equipment|水务与水处理设备|AWK XYL PNR VLTO
Laboratory diagnostics|医学检测|NTRA DGX LH
Genomics tools|基因技术工具|TWST ILMN TMO
Drug development services|医药研发服务|603259.SH CRL IQV
Drug manufacturing services|医药生产服务|207940.KS LONN.SW
Medical imaging|医学影像|GEHC SHL.DE
Medical supplies|医疗耗材|MDLN BDX BAX SOLV
Diabetes treatment|糖尿病治疗|LLY NOVO-B.CO
Diabetes devices|糖尿病管理设备|PODD DXCM ABT
Pharmaceuticals|制药|AZN.L ROP.SW NOVN.SW SAN.PA GSK.L MRK PFE 4502.T
Oncology therapies|肿瘤治疗|6160.HK 4519.T MRK BMY AZN.L ROP.SW
Immunology therapies|免疫疾病治疗|ARGX.BR UCB.BR ABBV REGN
Specialty medicines|专科药物|CSL.AX 4502.T MRK.DE GILD GALD.SW
Generic drugs|仿制药|TEVA SUNPHARMA.NS VTRS
Vision care|视力保健|EL.PA COO 7741.T
Consumer health & beauty|消费健康与美容|OR.PA EL GALD.SW PG
Household & personal care|家居与个人护理|ULVR.L HINDUNILVR.NS PG CL KMB
Packaged foods|包装食品|NESN.SW BN.PA NUTRESA.CL KHC GIS MDLZ
Nonalcoholic drinks|非酒精饮料|KO PEP CCEP KDP MNST 9633.HK
Beer|啤酒|ABI.BR HEIA.AS STZ
Distilled spirits|烈酒|DGE.L BF.B 600519.SH 000858.SZ
Tobacco|烟草|MO PM BTI 2914.T
Grocery retail|食品零售|L.TO TSCO.L KR WMT
Convenience stores|便利店|ATD.TO CASY
Large retailers|大型零售|WMT COST TGT WALMEX.MX
Home improvement|家居建材零售|HD LOW WES.AX TSCO
Home appliances|家电|000333.SZ SN
Home furnishings|家居用品|WSM TGT HD
Dining & food service|餐饮服务|CPG.L DRI MCD YUM
Fashion retail|时装零售|ITX.MC 9983.T TJX ROST
Athletic apparel & footwear|运动服饰与鞋履|NKE LULU DECK
Luxury goods|奢侈品|MC.PA RMS.PA CFR.SW CDI.PA 500114.BO TPR
Employment services|人力资源服务|6098.T PAYX ADP
Residential REITs|住宅地产信托|INVH CPT ESS MAA UDR
Industrial & storage REITs|工业与仓储地产信托|PLD IRM EXR PSA
Commercial property REITs|商业地产信托|BXP O SPG
Packaging materials|包装材料|BALL AMCR PKG SW
Electronics retail|消费电子零售|BBY AMZN WMT
IT hardware & services|企业硬件与技术服务|CDW HPE DELL 000938.SZ
Television & entertainment|电视与娱乐|FOXA CMCSA DIS SKYD
News & publishing|新闻出版|NWSA TRI REL.L
Wearable electronics|可穿戴设备|GRMN AAPL 005930.KS
Games & entertainment franchises|游戏与娱乐品牌|HAS 7974.T DIS
Institutional food services|机构餐饮供应链|SYY CPG.L
Timber & building supplies|木材与建材供应|WY HD LOW
Vehicle marketplaces|汽车交易平台|CPRT CVNA
Government IT & engineering|政府信息技术与工程|LDOS 6701.T PLTR
Data centers|数据中心|DLR EQIX APLD IRM
Clinical research technology|临床研究技术|VEEV IQV
Workplace supplies|企业用品|CTAS GWW FAST
Advertising platforms|广告平台|APP META GOOGL
Digital infrastructure|数字基础设施|VRSN GDDY AKAM NET
Financial software|金融软件|INTU FIS FISV
Cybersecurity|网络安全|GEN FTNT CRWD PANW
Live events|现场娱乐|LYV TKO
Beauty products|美妆产品|ULTA EL OR.PA
Health benefits|医疗保险与福利管理|CI CVS UNH ELV HUM CNC
Animal health|动物保健|ZTS IDXX
Surgical devices|外科医疗器械|ISRG SYK MDT JNJ
Cardiovascular devices|心血管器械|BSX EW MDT ABT
Orthopedics|骨科器械|SYK ZBH JNJ
Power tools|电动工具|SNA SWK
Heavy machinery|重型机械|CAT DE CMI VOLV-B.ST
Hospital & clinical services|医院与临床服务|DVA HCA UHS
Public sector software|公共部门软件|TYL PLTR
Industrial software|工业软件|TRMB PTC ROP
Medical distribution|医疗分销|MCK CAH COR MDLN
Engineering & contracting|工程承包|FIX EME PWR
Discount stores|折扣零售|DG DLTR
Specialty contracting & services|专业承包与服务|ROL CTAS
Cable networks|有线网络|CHTR CMCSA
Dental products|牙科产品|ALGN HSIC SOLV
Industrial instruments|工业仪器|AME FTV KEYS MTD
Lab instruments|实验室仪器|A WAT DHR TMO MTD
Water treatment|水处理|ECL XYL VLTO
Drug packaging & delivery|药品包装与给药|WST BDX
Construction equipment|建筑设备|URI CAT
`.trim().split('\n').map(line => line.split('|'));

    // Multiple listings of the same issuer must not occupy two slots.
    function create(industries = [], issuers = []) {
        const issuer = new Map();
        for (const symbols of [...issuers, ['000660.KS', 'SKHY'], ['603986.SH', '3986.HK']]) {
            for (const ticker of symbols) issuer.set(ticker, symbols[0]);
        }
        const id = ticker => issuer.get(ticker) || ticker;
        const groups = new Map();
        const businessLines = [];
        for (const [en, zh, tickers] of [...lines, ...industries]) {
            const members = tickers.split(/\s+/);
            const group = {en, zh, members};
            businessLines.push(group);
            for (const ticker of members) {
                if (!groups.has(ticker)) groups.set(ticker, []);
                groups.get(ticker).push(group);
            }
        }

        // Use the first business line with other covered companies. Only
        // compare across one shared activity, never across a whole sector.
        function match(ticker, available) {
            for (const {en, zh, members} of groups.get(ticker) || []) {
                const seen = new Set([id(ticker)]);
                const peers = [];
                for (const other of members) {
                    if (seen.has(id(other)) || !available.has(other)) continue;
                    seen.add(id(other));
                    peers.push(other);
                    if (peers.length === 5) break;
                }
                if (peers.length) return {en, zh, peers};
            }
            return null;
        }
        // Featured comparisons use every shared business line. The daily chart
        // picker still shows only its closest five peers in the first match.
        function comparisons(available, featured = []) {
            const pairs = new Map();
            function add(a, b, group) {
                if (!available.has(a) || !available.has(b) || a === b) return;
                // Preserve deliberate listing comparisons in the original set.
                if (group && id(a) === id(b)) return;
                const key = [id(a), id(b)].sort().join('|');
                if (!pairs.has(key)) pairs.set(key, {a, b, groups: []});
                const pair = pairs.get(key);
                if (group && !pair.groups.some(g => g.en === group.en)) {
                    pair.groups.push({en: group.en, zh: group.zh});
                }
            }
            for (const [a, b] of featured) add(a, b);
            for (const group of businessLines) {
                const members = group.members.filter(t => available.has(t));
                for (let i = 0; i < members.length; ++i) {
                    for (let j = i + 1; j < members.length; ++j) add(members[i], members[j], group);
                }
            }
            return [...pairs.values()];
        }
        return {match, comparisons};
    }
    if (typeof module !== 'undefined' && module.exports) module.exports = {create, lines};
    else root.SimilarStocks = create(root.SP500_INDUSTRIES, root.SP500_DATA?.companies.map(row => row[0]));
})(globalThis);
