/* ==========================================================================
   経営決裁（稟議）イベント定義 全24種（通常12・民間4・公立4・役員対立4）
   ========================================================================== */

import { clamp, round1 } from '../utils.js';
import { ensureExecutivesState, addChronicle } from '../state/store.js';
import { isPublicMode } from '../engine/projection.js';
import { flushPendingQueueOnIndepCorp } from '../engine/pending.js';
import { adjustExecutiveLoyalty } from '../engine/executives.js';

export const DECISION_EVENTS = [
  {
    id: 'generic_drugs',
    code: 'RINGI-01',
    dept: '薬局長起案',
    title: '後発医薬品（ジェネリック）への全面切替と共同購入交渉',
    desc: '医薬品卸との共同購入枠を活用し、採用薬品を後発品へ切り替える提案です。薬剤費率を大きく圧縮できますが、処方変更に伴う医師側の反発と説明負荷が見込まれます。',
    isAvailable: (s) => !s.completedDecisions.generic_drugs,
    options: [
      {
        code: '案A',
        label: '全面切替と共同購入を承認する',
        cost: 0,
        tags: [
          { type: 'pro', text: '永続：材料費率 -3%' },
          { type: 'con', text: '即時：疲労度 +7' },
          { type: 'con', text: '即時：医療の質 -2' }
        ],
        apply: (s) => {
          s.decisionMods.materialRateDelta -= 0.03;
          s.fatigue = clamp(s.fatigue + 7, 0, 100);
          s.quality = clamp(s.quality - 2, 0, 100);
          s.completedDecisions.generic_drugs = true;
          return '後発医薬品への全面切替を承認（材料費率 -3% / 疲労 +7 / 医療の質 -2）。';
        }
      },
      {
        code: '案B',
        label: '主要薬品のみ段階的に切り替える',
        cost: 0,
        tags: [
          { type: 'pro', text: '永続：材料費率 -1.5%' },
          { type: 'warn', text: '即時：疲労度 +2' }
        ],
        apply: (s) => {
          s.decisionMods.materialRateDelta -= 0.015;
          s.fatigue = clamp(s.fatigue + 2, 0, 100);
          s.completedDecisions.generic_drugs = true;
          return '主要薬品の段階的ジェネリック切替を承認（材料費率 -1.5% / 疲労 +2）。';
        }
      },
      {
        code: '案C',
        label: '先発品を維持して見送る',
        cost: 0,
        tags: [
          { type: 'pro', text: '即時：医療の質 +1' },
          { type: 'neutral', text: 'コスト変動なし' }
        ],
        apply: (s) => {
          s.quality = clamp(s.quality + 1, 0, 100);
          return '現行の処方方針を維持し、後発品切替を見送りました（医療の質 +1）。';
        }
      }
    ]
  },
  {
    id: 'medical_assoc_hotline',
    code: 'RINGI-02',
    dept: '地域連携室起案',
    title: '地域医師会への挨拶回りと紹介専用ホットライン開設',
    desc: '地域の開業医から急性期患者の紹介を増やすため、院長同行の挨拶回りと紹介専用直通回線の開設を提案します。安定した集患力向上が見込めます。',
    isAvailable: (s) => !s.completedDecisions.medical_assoc_hotline,
    options: [
      {
        code: '案A',
        label: 'ホットライン開設と訪問強化を承認',
        cost: 200,
        tags: [
          { type: 'pro', text: '永続：集患力 +8%' },
          { type: 'con', text: '即時：費用 200万円' },
          { type: 'warn', text: '即時：疲労度 +4' }
        ],
        apply: (s) => {
          s.decisionMods.demandDelta += 0.08;
          s.fatigue = clamp(s.fatigue + 4, 0, 100);
          s.completedDecisions.medical_assoc_hotline = true;
          return '紹介専用ホットラインを開設（集患力 +8% / 費用 200万 / 疲労 +4）。';
        }
      },
      {
        code: '案B',
        label: '紹介状優先受付のみ整備する',
        cost: 60,
        tags: [
          { type: 'pro', text: '永続：集患力 +3%' },
          { type: 'con', text: '即時：費用 60万円' },
          { type: 'warn', text: '即時：疲労度 +1' }
        ],
        apply: (s) => {
          s.decisionMods.demandDelta += 0.03;
          s.fatigue = clamp(s.fatigue + 1, 0, 100);
          s.completedDecisions.medical_assoc_hotline = true;
          return '紹介状優先受付窓口を整備（集患力 +3% / 費用 60万 / 疲労 +1）。';
        }
      },
      {
        code: '案C',
        label: '予算を温存し今回は見送る',
        cost: 0,
        tags: [{ type: 'neutral', text: '費用・パラメータ変動なし' }],
        apply: () => '紹介ホットライン開設を見送り、現状の連携体制を維持しました。'
      }
    ]
  },
  {
    id: 'university_doctor',
    code: 'RINGI-03',
    dept: '医局長起案',
    title: '大学医局からの若手医師派遣の打診',
    desc: '連携先の大学医局より、後期研修を終えた若手医師1名の派遣打診がありました。紹介手数料0円かつ月給120万円（通常150万円）で受け入れられますが、指導体制の負担が生じます。',
    isAvailable: (s) => s.staff.doctor < Math.ceil(s.beds / 8) + 2,
    options: [
      {
        code: '案A',
        label: '若手医師を即座に受け入れる',
        cost: 0,
        tags: [
          { type: 'pro', text: '採用費0円で医師 +1名' },
          { type: 'pro', text: '月給 120万（通常比-30万）' },
          { type: 'con', text: '即時：指導負荷 疲労 +6' },
          { type: 'warn', text: '即時：医療の質 -1' }
        ],
        apply: (s) => {
          s.staff.doctor += 1;
          s.decisionMods.doctorSalaryDiscountCount += 1;
          s.fatigue = clamp(s.fatigue + 6, 0, 100);
          s.quality = clamp(s.quality - 1, 0, 100);
          return '大学医局から若手医師1名を受入（採用費0円・月給120万 / 疲労 +6 / 質 -1）。';
        }
      },
      {
        code: '案B',
        label: '指導環境整備費を投じて受け入れる',
        cost: 150,
        tags: [
          { type: 'pro', text: '採用費0円で医師 +1名' },
          { type: 'pro', text: '月給 120万（通常比-30万）' },
          { type: 'con', text: '即時：整備費 150万円' },
          { type: 'warn', text: '即時：疲労度 +2' }
        ],
        apply: (s) => {
          s.staff.doctor += 1;
          s.decisionMods.doctorSalaryDiscountCount += 1;
          s.fatigue = clamp(s.fatigue + 2, 0, 100);
          return '指導環境を整備し若手医師1名を受入（整備費 150万・月給120万 / 疲労 +2）。';
        }
      },
      {
        code: '案C',
        label: '指導余裕がなく今回は辞退する',
        cost: 0,
        tags: [{ type: 'neutral', text: '人員・費用変動なし' }],
        apply: () => '大学医局からの若手医師派遣の打診を丁重に辞退しました。'
      }
    ]
  },
  {
    id: 'care_facility_pact',
    code: 'RINGI-04',
    dept: '地域連携室・MSW起案',
    title: '近隣介護施設との後方連携協定の締結',
    desc: '急性期治療後の転院・退院先を円滑に確保するため、近隣の老健・特養グループと優先受入協定を結ぶ提案です。平均在院日数を短縮し、病床回転率を高められます。',
    isAvailable: (s) => !s.completedDecisions.care_facility_pact,
    options: [
      {
        code: '案A',
        label: '複数施設と包括連携協定を締結',
        cost: 80,
        tags: [
          { type: 'pro', text: '永続：平均在院日数 -0.7日' },
          { type: 'con', text: '即時：調整費 80万円' },
          { type: 'warn', text: '即時：MSW負荷 疲労 +4' }
        ],
        apply: (s) => {
          s.decisionMods.alosDelta -= 0.7;
          s.fatigue = clamp(s.fatigue + 4, 0, 100);
          s.completedDecisions.care_facility_pact = true;
          return '近隣介護施設と包括連携協定を締結（平均在院日数 -0.7日 / 費用 80万 / 疲労 +4）。';
        }
      },
      {
        code: '案B',
        label: '1施設のみ試行連携を開始',
        cost: 0,
        tags: [
          { type: 'pro', text: '永続：平均在院日数 -0.3日' },
          { type: 'warn', text: '即時：疲労度 +1' }
        ],
        apply: (s) => {
          s.decisionMods.alosDelta -= 0.3;
          s.fatigue = clamp(s.fatigue + 1, 0, 100);
          s.completedDecisions.care_facility_pact = true;
          return '1施設との試行後方連携を開始（平均在院日数 -0.3日 / 疲労 +1）。';
        }
      },
      {
        code: '案C',
        label: '現行の個別調整を続ける',
        cost: 0,
        tags: [{ type: 'neutral', text: '変更なし' }],
        apply: () => '介護施設との協定締結を見送り、現行の退院調整を継続しました。'
      }
    ]
  },
  {
    id: 'demo_equipment_lease',
    code: 'RINGI-05',
    dept: '事務長起案',
    title: '医療機器メーカーからの最新デモ機リース提案',
    desc: '最新世代の診断支援ユニットを3ヶ月限定で特別リースする提案が届いています。期間中の医療の質と集患力を押し上げられますが、毎月のリース料が発生します。',
    isAvailable: (s) => !s.tempBuffs.some((b) => b.id === 'demo_lease'),
    options: [
      {
        code: '案A',
        label: '3ヶ月間のデモリースを契約する',
        cost: 0,
        tags: [
          { type: 'pro', text: '3ヶ月間：医療の質 +5' },
          { type: 'pro', text: '3ヶ月間：集患力 +4%' },
          { type: 'con', text: '3ヶ月間：リース料 100万/月' }
        ],
        apply: (s) => {
          s.tempBuffs.push({
            id: 'demo_lease',
            name: '最新デモ機リース',
            monthsLeft: 3,
            qualityBonus: 5,
            demandBonus: 0.04,
            monthlyCost: 100
          });
          return '最新デモ機の3ヶ月リースを契約（質 +5・集患 +4% / 月額100万）。';
        }
      },
      {
        code: '案B',
        label: '1ヶ月のみ短期トライアル契約',
        cost: 80,
        tags: [
          { type: 'pro', text: '1ヶ月間：医療の質 +3・集患 +3%' },
          { type: 'con', text: '即時：試用料 80万円' }
        ],
        apply: (s) => {
          s.tempBuffs.push({
            id: 'demo_lease',
            name: 'デモ機短期試用',
            monthsLeft: 1,
            qualityBonus: 3,
            demandBonus: 0.03,
            monthlyCost: 0
          });
          return '最新デモ機の1ヶ月試用を承認（質 +3・集患 +3% / 費用 80万）。';
        }
      },
      {
        code: '案C',
        label: '固定費増を避けて辞退する',
        cost: 0,
        tags: [{ type: 'neutral', text: 'コスト変動なし' }],
        apply: () => '医療機器デモリースの提案を辞退しました。'
      }
    ]
  },
  {
    id: 'nurse_night_shift',
    code: 'RINGI-06',
    dept: '看護部長起案',
    title: '看護部からの夜勤シフト見直し・手当増額要求',
    desc: '病棟看護師から夜勤負担の軽減と夜勤手当の引き上げ要望が上がっています。承認すれば離職リスクを大幅に抑えられますが、看護師人件費（固定費）が恒久的に増加します。',
    isAvailable: (s) => !s.completedDecisions.nurse_night_shift,
    options: [
      {
        code: '案A',
        label: '手当増額とシフト改善を満額承認',
        cost: 0,
        tags: [
          { type: 'pro', text: '永続：離職確率 35%軽減' },
          { type: 'pro', text: '即時：疲労 -10・月次 -2' },
          { type: 'con', text: '永続：看護師月給 +3万/人' }
        ],
        apply: (s) => {
          s.decisionMods.nurseSalaryDelta += 3;
          s.decisionMods.turnoverRiskMult = round1(s.decisionMods.turnoverRiskMult * 0.65 * 100) / 100;
          s.decisionMods.fatigueMonthlyDelta -= 2;
          s.fatigue = clamp(s.fatigue - 10, 0, 100);
          s.completedDecisions.nurse_night_shift = true;
          return '夜勤手当増額・シフト改善を承認（離職率35%減・疲労 -10 / 看護師月給 +3万）。';
        }
      },
      {
        code: '案B',
        label: '手当の一部増額で折衷案を提示',
        cost: 0,
        tags: [
          { type: 'pro', text: '永続：離職確率 15%軽減' },
          { type: 'pro', text: '即時：疲労度 -4' },
          { type: 'warn', text: '永続：看護師月給 +2万/人' }
        ],
        apply: (s) => {
          s.decisionMods.nurseSalaryDelta += 2;
          s.decisionMods.turnoverRiskMult = round1(s.decisionMods.turnoverRiskMult * 0.85 * 100) / 100;
          s.fatigue = clamp(s.fatigue - 4, 0, 100);
          s.completedDecisions.nurse_night_shift = true;
          return '夜勤手当の一部増額で合意（離職率15%減・疲労 -4 / 看護師月給 +2万）。';
        }
      },
      {
        code: '案C',
        label: '財務事情を説明し据え置きとする',
        cost: 0,
        tags: [
          { type: 'pro', text: '人件費の増加なし' },
          { type: 'con', text: '即時：士気低下 疲労 +6' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue + 6, 0, 100);
          return '夜勤手当を据え置いた結果、看護部の不満が高まりました（疲労 +6）。';
        }
      }
    ]
  },
  {
    id: 'health_checkup_shift',
    code: 'RINGI-07',
    dept: '事務長起案',
    title: '不採算外来の縮小と健診・人間ドック枠の拡大',
    desc: '赤字が続いている一部一般外来枠を縮小し、収益性の高い企業健診・人間ドック枠へ転換する再編案です。毎月安定した収益増が見込めますが、地元住民の評判には影響します。',
    isAvailable: (s) => !s.completedDecisions.health_checkup_shift,
    options: [
      {
        code: '案A',
        label: '健診・人間ドック枠を大幅拡大する',
        cost: 0,
        tags: [
          { type: 'pro', text: '永続：医業収益 +150万/月' },
          { type: 'con', text: '即時：地域評判（質）-4' }
        ],
        apply: (s) => {
          s.decisionMods.extraMonthlyRevenue += 150;
          s.quality = clamp(s.quality - 4, 0, 100);
          s.completedDecisions.health_checkup_shift = true;
          return '不採算外来を縮小し健診・ドック枠を拡大（収益 +150万/月 / 医療の質 -4）。';
        }
      },
      {
        code: '案B',
        label: '午後枠のみ小規模に転換する',
        cost: 0,
        tags: [
          { type: 'pro', text: '永続：医業収益 +70万/月' },
          { type: 'warn', text: '即時：医療の質 -1' }
        ],
        apply: (s) => {
          s.decisionMods.extraMonthlyRevenue += 70;
          s.quality = clamp(s.quality - 1, 0, 100);
          s.completedDecisions.health_checkup_shift = true;
          return '午後枠のみ健診・ドックへ転換（収益 +70万/月 / 医療の質 -1）。';
        }
      },
      {
        code: '案C',
        label: '地域医療を優先し外来を維持する',
        cost: 0,
        tags: [
          { type: 'pro', text: '即時：医療の質 +2' },
          { type: 'neutral', text: '増収なし' }
        ],
        apply: (s) => {
          s.quality = clamp(s.quality + 2, 0, 100);
          return '地域住民向け外来を維持し、信頼を高めました（医療の質 +2）。';
        }
      }
    ]
  },
  {
    id: 'infection_control',
    code: 'RINGI-08',
    dept: '感染対策委員会起案',
    title: '院内感染対策の強化キャンペーン',
    desc: '手指衛生・防護資材・環境消毒プロトコルを一斉強化する提案です。消耗品コストはかさみますが、医療の質向上と医療事故・院内感染リスクの持続的な低減につながります。',
    isAvailable: (s) => !s.completedDecisions.infection_control,
    options: [
      {
        code: '案A',
        label: '全病棟で徹底強化キャンペーンを実施',
        cost: 120,
        tags: [
          { type: 'pro', text: '即時：医療の質 +4' },
          { type: 'pro', text: '永続：事故確率 25%軽減' },
          { type: 'con', text: '即時：消耗品費 120万円' }
        ],
        apply: (s) => {
          s.quality = clamp(s.quality + 4, 0, 100);
          s.decisionMods.accidentRiskMult = round1(s.decisionMods.accidentRiskMult * 0.75 * 100) / 100;
          s.completedDecisions.infection_control = true;
          return '院内感染対策キャンペーンを実施（医療の質 +4・事故確率25%軽減 / 費用 120万）。';
        }
      },
      {
        code: '案B',
        label: 'マニュアル周知と簡易点検に留める',
        cost: 20,
        tags: [
          { type: 'pro', text: '即時：医療の質 +1' },
          { type: 'con', text: '即時：費用 20万・疲労 +2' }
        ],
        apply: (s) => {
          s.quality = clamp(s.quality + 1, 0, 100);
          s.fatigue = clamp(s.fatigue + 2, 0, 100);
          return '感染対策マニュアルの再周知を実施（医療の質 +1 / 費用 20万 / 疲労 +2）。';
        }
      },
      {
        code: '案C',
        label: '現行の標準対策を継続する',
        cost: 0,
        tags: [{ type: 'neutral', text: '変動なし' }],
        apply: () => '院内感染対策は現行の標準運用を継続しました。'
      }
    ]
  },
  {
    id: 'local_media_coverage',
    code: 'RINGI-09',
    dept: '広報・事務長起案',
    title: '地元メディアからの救急・病棟密着取材依頼',
    desc: '地元テレビ局から急性期医療の現場を紹介する特集番組の取材依頼がありました。放送されればブランド力と集患力が大きく伸びますが、現場負荷と不備露呈のリスクも伴います。',
    isAvailable: (s) => !s.tempBuffs.some((b) => b.id === 'media_boost'),
    options: [
      {
        code: '案A',
        label: '病棟・救急の全面密着取材を受ける',
        cost: 0,
        tags: [
          { type: 'pro', text: '80%：質 +6＆3ヶ月集患 +6%' },
          { type: 'con', text: '20%：粗が露呈し質 -4' },
          { type: 'warn', text: '即時：対応負荷 疲労 +6' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue + 6, 0, 100);
          if (Math.random() < 0.80) {
            s.quality = clamp(s.quality + 6, 0, 100);
            s.tempBuffs.push({
              id: 'media_boost',
              name: '地元メディア放送効果',
              monthsLeft: 3,
              demandBonus: 0.06
            });
            return '密着取材が好評を博し、病院の評判が大きく向上（医療の質 +6・3ヶ月集患 +6% / 疲労 +6）。';
          } else {
            s.quality = clamp(s.quality - 4, 0, 100);
            return '取材中に現場の混乱が報じられ、評判を落としました（医療の質 -4 / 疲労 +6）。';
          }
        }
      },
      {
        code: '案B',
        label: '院長インタビューのみ安全に受ける',
        cost: 0,
        tags: [
          { type: 'pro', text: '確定：質 +2＆3ヶ月集患 +2%' },
          { type: 'warn', text: '即時：疲労度 +2' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue + 2, 0, 100);
          s.quality = clamp(s.quality + 2, 0, 100);
          s.tempBuffs.push({
            id: 'media_boost',
            name: '広報インタビュー効果',
            monthsLeft: 3,
            demandBonus: 0.02
          });
          return '院長インタビューが放映され、安定した広報効果を得ました（質 +2・3ヶ月集患 +2% / 疲労 +2）。';
        }
      },
      {
        code: '案C',
        label: '診療業務を優先し取材を辞退する',
        cost: 0,
        tags: [{ type: 'neutral', text: '現場負荷・変動なし' }],
        apply: () => '診療業務への影響を配慮し、メディア取材を辞退しました。'
      }
    ]
  },
  {
    id: 'qc_circle_support',
    code: 'RINGI-10',
    dept: '医療安全・事務長起案',
    title: 'スタッフ有志の業務改善（QCサークル）活動への予算支援',
    desc: '看護師・セラピスト・事務の有志チームが、退院調整と申し送り短縮に向けた業務改善（QC）活動を立ち上げました。予算を支援することで院内定着を後押しできます。',
    isAvailable: (s) => !s.completedDecisions.qc_circle_support,
    options: [
      {
        code: '案A',
        label: '改善予算 150万円を満額支援する',
        cost: 150,
        tags: [
          { type: 'pro', text: '永続：平均在院日数 -0.5日' },
          { type: 'pro', text: '即時：疲労 -3・医療の質 +2' },
          { type: 'con', text: '即時：支援予算 150万円' }
        ],
        apply: (s) => {
          s.decisionMods.alosDelta -= 0.5;
          s.fatigue = clamp(s.fatigue - 3, 0, 100);
          s.quality = clamp(s.quality + 2, 0, 100);
          s.completedDecisions.qc_circle_support = true;
          return 'QCサークル活動を全面支援（平均在院日数 -0.5日・疲労 -3・質 +2 / 費用 150万）。';
        }
      },
      {
        code: '案B',
        label: '小規模な活動費 50万円のみ支給',
        cost: 50,
        tags: [
          { type: 'pro', text: '即時：疲労 -2・医療の質 +1' },
          { type: 'con', text: '即時：費用 50万円' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue - 2, 0, 100);
          s.quality = clamp(s.quality + 1, 0, 100);
          return 'QCサークル活動へ小規模支援を実施（疲労 -2・医療の質 +1 / 費用 50万）。';
        }
      },
      {
        code: '案C',
        label: '予算配分を見送り自主活動に委ねる',
        cost: 0,
        tags: [{ type: 'neutral', text: '費用・パラメータ変動なし' }],
        apply: () => 'QCサークルへの予算支援を見送りました。'
      }
    ]
  },
  {
    id: 'direct_recruiting',
    code: 'RINGI-11',
    dept: '人事・事務長起案',
    title: '自社採用サイト刷新とリファラル採用制度の導入',
    desc: '高額な人材紹介会社への依存から脱却するため、自社採用サイトの刷新と職員紹介制度（リファラル）の立ち上げを提案します。今後の増員・増床時のキャッシュ負担を抑えられます。',
    isAvailable: (s) => !s.completedDecisions.direct_recruiting,
    options: [
      {
        code: '案A',
        label: '採用サイト刷新と紹介制度を導入',
        cost: 180,
        tags: [
          { type: 'pro', text: '永続：全職種の採用費 20%OFF' },
          { type: 'con', text: '即時：構築費 180万円' },
          { type: 'warn', text: '即時：準備負荷 疲労 +3' }
        ],
        apply: (s) => {
          s.decisionMods.hireCostMult = round1(s.decisionMods.hireCostMult * 0.80 * 100) / 100;
          s.fatigue = clamp(s.fatigue + 3, 0, 100);
          s.completedDecisions.direct_recruiting = true;
          return '自社採用サイトとリファラル制度を導入（全職種の採用費 20%OFF / 費用 180万 / 疲労 +3）。';
        }
      },
      {
        code: '案B',
        label: '低予算でSNS採用広報のみ開始',
        cost: 50,
        tags: [
          { type: 'pro', text: '永続：全職種の採用費 8%OFF' },
          { type: 'con', text: '即時：費用 50万・疲労 +2' }
        ],
        apply: (s) => {
          s.decisionMods.hireCostMult = round1(s.decisionMods.hireCostMult * 0.92 * 100) / 100;
          s.fatigue = clamp(s.fatigue + 2, 0, 100);
          s.completedDecisions.direct_recruiting = true;
          return 'SNS採用広報を開始（全職種の採用費 8%OFF / 費用 50万 / 疲労 +2）。';
        }
      },
      {
        code: '案C',
        label: '従来の紹介会社経由を維持する',
        cost: 0,
        tags: [{ type: 'neutral', text: '変更なし' }],
        apply: () => '自社採用サイトの刷新を見送りました。'
      }
    ]
  },
  {
    id: 'night_emergency_triage',
    code: 'RINGI-12',
    dept: '救急部長起案',
    title: '夜間・休日救急のトリアージ受入基準の見直し',
    desc: '夜間・休日の救急搬送増加を受け、今後3ヶ月間の救急受入ポリシーをどう定めるか判断を求められています。重症患者集中か、地域貢献としての全面受入かの選択です。',
    isAvailable: (s) => !s.tempBuffs.some((b) => b.id === 'triage_policy'),
    options: [
      {
        code: '案A',
        label: '重症急性期へ集中（トリアージ厳格化）',
        cost: 0,
        tags: [
          { type: 'pro', text: '3ヶ月間：在院日数 -0.6日' },
          { type: 'pro', text: '3ヶ月間：月次疲労 -4pt' },
          { type: 'warn', text: '3ヶ月間：集患力 -4%' }
        ],
        apply: (s) => {
          s.tempBuffs.push({
            id: 'triage_policy',
            name: '重症集中トリアージ',
            monthsLeft: 3,
            alosBonus: -0.6,
            fatigueBonus: -4,
            demandBonus: -0.04
          });
          return '夜間救急の重症集中トリアージを3ヶ月導入（在院 -0.6日・疲労 -4/月 / 集患 -4%）。';
        }
      },
      {
        code: '案B',
        label: '断らない救急を徹底し受入を拡大',
        cost: 0,
        tags: [
          { type: 'pro', text: '3ヶ月間：集患力 +6%' },
          { type: 'pro', text: '即時：医療の質 +2' },
          { type: 'con', text: '3ヶ月間：月次疲労 +5pt' }
        ],
        apply: (s) => {
          s.quality = clamp(s.quality + 2, 0, 100);
          s.tempBuffs.push({
            id: 'triage_policy',
            name: '夜間救急受入強化',
            monthsLeft: 3,
            demandBonus: 0.06,
            fatigueBonus: 5
          });
          return '断らない救急方針を3ヶ月徹底（集患 +6%・質 +2 / 月次疲労 +5pt）。';
        }
      },
      {
        code: '案C',
        label: '現行の受入基準を維持する',
        cost: 0,
        tags: [{ type: 'neutral', text: '現行体制を維持' }],
        apply: () => '夜間・休日救急の受入基準は現行通り維持しました。'
      }
    ]
  },
  // --- 民間医療法人モード専用決裁（4種） ---
  {
    id: 'priv_main_bank',
    code: 'RINGI-P1',
    mode: 'private',
    dept: '財務・メインバンク担当起案',
    title: 'メインバンクからの協調融資・長期優遇金利パッケージ提案',
    desc: '取引銀行より、当医療法人の財務開示とコミットメントライン契約を条件に、長期借入金利を引き下げる優遇提案がありました。今後の拡大投資に備えた金融戦略の判断です。',
    isAvailable: (s) => !s.completedDecisions.priv_main_bank && s.turn >= 4,
    options: [
      {
        code: '案A',
        label: '包括コミットメント契約を締結する',
        cost: 120,
        tags: [
          { type: 'pro', text: '永続：融資金利 年-0.9%' },
          { type: 'con', text: '即時：契約手数料 120万円' },
          { type: 'warn', text: '即時：監査対応 疲労 +2' }
        ],
        apply: (s) => {
          s.bankRateDiscount = (Number(s.bankRateDiscount) || 0) + 0.00075;
          s.fatigue = clamp(s.fatigue + 2, 0, 100);
          s.completedDecisions.priv_main_bank = true;
          return 'メインバンクと優遇契約を締結（永続金利 年-0.9% / 手数料 120万 / 疲労 +2）。';
        }
      },
      {
        code: '案B',
        label: '簡易財務開示のみで小幅優遇を得る',
        cost: 30,
        tags: [
          { type: 'pro', text: '永続：融資金利 年-0.4%' },
          { type: 'con', text: '即時：手数料 30万円' }
        ],
        apply: (s) => {
          s.bankRateDiscount = (Number(s.bankRateDiscount) || 0) + 0.00033;
          s.completedDecisions.priv_main_bank = true;
          return '簡易財務開示により金利優遇を獲得（永続金利 年-0.4% / 費用 30万）。';
        }
      },
      {
        code: '案C',
        label: '無借金経営を志向し見送る',
        cost: 0,
        tags: [{ type: 'neutral', text: '費用・変動なし' }],
        apply: () => 'メインバンクの優遇契約を見送り、現行条件を維持しました。'
      }
    ]
  },
  {
    id: 'priv_group_senior',
    code: 'RINGI-P2',
    mode: 'private',
    dept: '法人企画室起案',
    title: '医療法人グループ再編・関連サ高住（高齢者住宅）との連携強化',
    desc: '関連法人が運営するサービス付き高齢者向け住宅（サ高住）との医療連携を強化する案です。退院後の受け皿確保と付帯収益の拡大を同時に狙えます。',
    isAvailable: (s) => !s.completedDecisions.priv_group_senior && s.turn >= 5,
    options: [
      {
        code: '案A',
        label: '法人グループ連携網を本格構築する',
        cost: 300,
        tags: [
          { type: 'pro', text: '永続：平均在院日数 -0.6日' },
          { type: 'pro', text: '永続：付帯収益 +100万/月' },
          { type: 'con', text: '即時：整備費 300万円' },
          { type: 'warn', text: '即時：疲労度 +3' }
        ],
        apply: (s) => {
          s.decisionMods.alosDelta -= 0.6;
          s.decisionMods.extraMonthlyRevenue += 100;
          s.fatigue = clamp(s.fatigue + 3, 0, 100);
          s.completedDecisions.priv_group_senior = true;
          return '関連サ高住とのグループ医療連携を構築（在院 -0.6日・収益 +100万/月 / 費用 300万）。';
        }
      },
      {
        code: '案B',
        label: '訪問診療・退院紹介のみ部分提携する',
        cost: 100,
        tags: [
          { type: 'pro', text: '永続：平均在院日数 -0.3日' },
          { type: 'pro', text: '永続：地域支持率 +3%' },
          { type: 'con', text: '即時：費用 100万円' }
        ],
        apply: (s) => {
          s.decisionMods.alosDelta -= 0.3;
          s.regionalSupport = clamp(s.regionalSupport + 3, 0, 100);
          s.completedDecisions.priv_group_senior = true;
          return '関連サ高住との部分提携を開始（在院 -0.3日・地域支持率 +3% / 費用 100万）。';
        }
      },
      {
        code: '案C',
        label: '本院の急性期運営に専念し見送る',
        cost: 0,
        tags: [{ type: 'neutral', text: '変更なし' }],
        apply: () => '関連サ高住とのグループ連携案を見送りました。'
      }
    ]
  },
  {
    id: 'priv_exec_bonus',
    code: 'RINGI-P3',
    mode: 'private',
    dept: '理事会事務局起案',
    title: '職員への決算賞与支給・内部留保配分の決裁',
    desc: '民間医療法人として当期の利益配分を決定します。現場スタッフへ特別決算賞与を還元して士気と定着率を高めるか、内部留保を優先して納税・投資資金を残すかの判断です。',
    isAvailable: (s) => s.turn >= 6 && s.cash >= 600,
    options: [
      {
        code: '案A',
        label: '全職員へ特別決算賞与を支給する',
        cost: 350,
        tags: [
          { type: 'pro', text: '即時：疲労度 -14・質 +3' },
          { type: 'pro', text: '課税所得控除 +350万' },
          { type: 'con', text: '即時：支給総額 350万円' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue - 14, 0, 100);
          s.quality = clamp(s.quality + 3, 0, 100);
          s.taxDeductionBonus = (Number(s.taxDeductionBonus) || 0) + 350;
          return '全職員へ特別決算賞与を支給（疲労 -14・質 +3・節税控除 350万 / 支出 350万）。';
        }
      },
      {
        code: '案B',
        label: '中堅・看護部門中心に小規模賞与を支給',
        cost: 150,
        tags: [
          { type: 'pro', text: '即時：疲労度 -6・質 +1' },
          { type: 'pro', text: '課税所得控除 +150万' },
          { type: 'con', text: '即時：支給総額 150万円' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue - 6, 0, 100);
          s.quality = clamp(s.quality + 1, 0, 100);
          s.taxDeductionBonus = (Number(s.taxDeductionBonus) || 0) + 150;
          return '小規模な決算賞与を支給（疲労 -6・質 +1・節税控除 150万 / 支出 150万）。';
        }
      },
      {
        code: '案C',
        label: '全額を内部留保としてキャッシュ温存',
        cost: 0,
        tags: [
          { type: 'pro', text: '手元キャッシュ温存' },
          { type: 'warn', text: '即時：士気低下 疲労 +4' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue + 4, 0, 100);
          return '決算賞与を見送り内部留保を優先しました（疲労 +4）。';
        }
      }
    ]
  },
  {
    id: 'priv_tax_planning',
    code: 'RINGI-P4',
    mode: 'private',
    dept: '顧問税理士・財務部起案',
    title: '3月決算に向けた前倒し環境修繕・節税対策の提案',
    desc: '顧問税理士より、3月決算で法人税（約28%）として現金流出する前に、病棟備品更新や医療安全研修へ前倒し経費計上を行う節税パッケージの提案がありました。',
    isAvailable: (s) => (s.month === 1 || s.month === 2 || s.month === 3) && (s.fiscalYearOperatingProfit || 0) > 500,
    options: [
      {
        code: '案A',
        label: '病棟環境・医療安全設備へ前倒し投資',
        cost: 400,
        tags: [
          { type: 'pro', text: '課税所得控除 +450万（節税約126万）' },
          { type: 'pro', text: '即時：医療の質 +4・疲労 -5' },
          { type: 'con', text: '即時：支出 400万円' }
        ],
        apply: (s) => {
          s.taxDeductionBonus = (Number(s.taxDeductionBonus) || 0) + 450;
          s.quality = clamp(s.quality + 4, 0, 100);
          s.fatigue = clamp(s.fatigue - 5, 0, 100);
          return '決算前の前倒し環境投資を実施（課税控除 450万・質 +4・疲労 -5 / 支出 400万）。';
        }
      },
      {
        code: '案B',
        label: '消耗品・研修費の軽微な前倒しに留める',
        cost: 150,
        tags: [
          { type: 'pro', text: '課税所得控除 +180万' },
          { type: 'pro', text: '即時：医療の質 +2' },
          { type: 'con', text: '即時：支出 150万円' }
        ],
        apply: (s) => {
          s.taxDeductionBonus = (Number(s.taxDeductionBonus) || 0) + 180;
          s.quality = clamp(s.quality + 2, 0, 100);
          return '研修費・備品の前倒し計上を実施（課税控除 180万・質 +2 / 支出 150万）。';
        }
      },
      {
        code: '案C',
        label: '納税資金を現金のまま確保する',
        cost: 0,
        tags: [{ type: 'neutral', text: '手元現金を維持' }],
        apply: () => '前倒し節税投資を見送り、3月納税に向けて手元現金を温存しました。'
      }
    ]
  },
  // --- 公立病院モード専用決裁（4種） ---
  {
    id: 'pub_assembly_grill',
    code: 'RINGI-M1',
    mode: 'public',
    dept: '市議会・病院事務局起案',
    title: '市議会 決算特別委員会での病院経営・赤字追及答弁',
    desc: '市議会から「多額の繰入金（税金）を投じているにもかかわらず病院経営の効率が不十分ではないか」との厳しい質問通告が届きました。事業管理者としての答弁方針を決定してください。',
    isAvailable: (s) => s.turn >= 4,
    options: [
      {
        code: '案A',
        label: '具体的なコスト削減・収支改善計画を約束する',
        cost: 0,
        tags: [
          { type: 'pro', text: '即時：地域信頼度 +8' },
          { type: 'pro', text: '3ヶ月間：在院日数 -0.5日' },
          { type: 'con', text: '即時：現場締め付け 疲労 +7' }
        ],
        apply: (s) => {
          s.publicTrust = clamp((s.publicTrust || 60) + 8, 0, 100);
          s.fatigue = clamp(s.fatigue + 7, 0, 100);
          s.tempBuffs.push({
            id: 'assembly_reform',
            name: '議会公約・経営効率化推進',
            monthsLeft: 3,
            alosBonus: -0.5
          });
          return '議会へ抜本的な経営改善計画を約束（地域信頼度 +8・3ヶ月在院 -0.5日 / 疲労 +7）。';
        }
      },
      {
        code: '案B',
        label: '救急・不採算医療の公益性を丁寧に説明する',
        cost: 50,
        tags: [
          { type: 'pro', text: '即時：地域信頼度 +3・質 +1' },
          { type: 'con', text: '即時：資料作成費 50万・疲労 +2' }
        ],
        apply: (s) => {
          s.publicTrust = clamp((s.publicTrust || 60) + 3, 0, 100);
          s.quality = clamp(s.quality + 1, 0, 100);
          s.fatigue = clamp(s.fatigue + 2, 0, 100);
          return '市議会にて公益性と地域貢献を丁寧に説明（地域信頼度 +3・質 +1 / 費用 50万）。';
        }
      },
      {
        code: '案C',
        label: '現場優先を主張し議会要求を突っぱねる',
        cost: 0,
        tags: [
          { type: 'pro', text: '即時：職員の結束 疲労 -4' },
          { type: 'con', text: '即時：議会反発 地域信頼度 -9' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue - 4, 0, 100);
          s.publicTrust = clamp((s.publicTrust || 60) - 9, 0, 100);
          return '議会の追及を退け現場を守りましたが、議会との関係が悪化（疲労 -4 / 地域信頼度 -9）。';
        }
      }
    ]
  },
  {
    id: 'pub_mayor_pediatric',
    code: 'RINGI-M2',
    mode: 'public',
    dept: '市長室・地域医療課起案',
    title: '市長からの不採算「小児科・周産期外来」の維持・拡充要請',
    desc: '周辺民間病院の撤退を受け、市長より公立病院として不採算の小児救急・周産期外来を引き受けてほしいと強い要請がありました。地域信頼と繰入金増の引き換えに現場負荷が増します。',
    isAvailable: (s) => !s.completedDecisions.pub_mayor_pediatric && s.turn >= 5,
    options: [
      {
        code: '案A',
        label: '公的使命として全面受入・拡充を承諾する',
        cost: 0,
        tags: [
          { type: 'pro', text: '即時：地域信頼度 +10・支持率 +5%' },
          { type: 'pro', text: '永続：3月繰入金 +600万/年' },
          { type: 'con', text: '永続：月次疲労 +3pt' }
        ],
        apply: (s) => {
          s.publicTrust = clamp((s.publicTrust || 60) + 10, 0, 100);
          s.regionalSupport = clamp(s.regionalSupport + 5, 0, 100);
          s.publicExtraSubsidy = (Number(s.publicExtraSubsidy) || 0) + 600;
          s.decisionMods.fatigueMonthlyDelta += 3;
          s.completedDecisions.pub_mayor_pediatric = true;
          return '小児科・周産期外来の拡充を承諾（地域信頼度 +10・繰入金 +600万/年 / 月次疲労 +3）。';
        }
      },
      {
        code: '案B',
        label: '平日日中のみ限定開設で折衷する',
        cost: 0,
        tags: [
          { type: 'pro', text: '即時：地域信頼度 +4・支持率 +2%' },
          { type: 'pro', text: '永続：3月繰入金 +250万/年' },
          { type: 'warn', text: '永続：月次疲労 +1pt' }
        ],
        apply: (s) => {
          s.publicTrust = clamp((s.publicTrust || 60) + 4, 0, 100);
          s.regionalSupport = clamp(s.regionalSupport + 2, 0, 100);
          s.publicExtraSubsidy = (Number(s.publicExtraSubsidy) || 0) + 250;
          s.decisionMods.fatigueMonthlyDelta += 1;
          s.completedDecisions.pub_mayor_pediatric = true;
          return '平日日中の小児外来開設で合意（地域信頼度 +4・繰入金 +250万/年 / 月次疲労 +1）。';
        }
      },
      {
        code: '案C',
        label: '人員不足を理由に丁重に辞退する',
        cost: 0,
        tags: [
          { type: 'pro', text: '現場負荷の増加なし' },
          { type: 'con', text: '即時：地域信頼度 -7' }
        ],
        apply: (s) => {
          s.publicTrust = clamp((s.publicTrust || 60) - 7, 0, 100);
          return '市長からの小児・周産期拡充要請を辞退しました（地域信頼度 -7）。';
        }
      }
    ]
  },
  {
    id: 'pub_indep_corp',
    code: 'RINGI-M3',
    mode: 'public',
    dept: '自治体改革推進室起案',
    title: '【重要改革】地方独立行政法人化（独法化）への経営形態移行',
    desc: '自治体直営の硬直した予算・人事制度から脱却し、「地方独立行政法人」へ移行する抜本改革案が議会へ上程できる段階に達しました。移行コストと一時的混乱は大きいものの、不採算維持費の半減・承認ラグ解消・給与柔軟化が実現します。',
    isAvailable: (s) => !s.publicIndepCorp && s.turn >= 8 && (s.publicTrust || 50) >= 35,
    options: [
      {
        code: '案A',
        label: '地方独立行政法人化（独法化）を断行する',
        cost: 800,
        tags: [
          { type: 'pro', text: '永続：不採算義務コスト半減・承認ラグ解消' },
          { type: 'pro', text: '永続：人件費割増縮小＆定期昇給停止・退職解禁' },
          { type: 'con', text: '即時：移行費 800万・疲労 +12' }
        ],
        apply: (s) => {
          s.publicIndepCorp = true;
          s.fatigue = clamp(s.fatigue + 12, 0, 100);
          s.publicTrust = clamp((s.publicTrust || 60) + 6, 0, 100);
          s.completedDecisions.pub_indep_corp = true;
          flushPendingQueueOnIndepCorp();
          addChronicle(
            '改革',
            '地方独立行政法人（独法化）へ移行完了',
            '自治体直営から独法化を実現。議会承認タイムラグ解消と柔軟な人事・給与体制を確立しました。',
            true
          );
          return '地方独立行政法人化を断行！採用・投資の承認待ちが即時解消され、給与体系が柔軟化しました（費用 800万 / 疲労 +12）。';
        }
      },
      {
        code: '案B',
        label: '移行準備委員会のみ設置し時期を待つ',
        cost: 150,
        tags: [
          { type: 'pro', text: '即時：地域信頼度 +4' },
          { type: 'con', text: '即時：調査費 150万円' }
        ],
        apply: (s) => {
          s.publicTrust = clamp((s.publicTrust || 60) + 4, 0, 100);
          return '独法化に向けた準備委員会を設置しました（地域信頼度 +4 / 費用 150万）。次回再検討が可能です。';
        }
      },
      {
        code: '案C',
        label: '自治体直営の安定性を重視し見送る',
        cost: 0,
        tags: [
          { type: 'pro', text: '職員組合の反発回避（疲労 -3）' },
          { type: 'neutral', text: '直営体制を維持' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue - 3, 0, 100);
          return '独法化を見送り、自治体直営体制を維持しました（疲労 -3）。';
        }
      }
    ]
  },
  {
    id: 'pub_special_bond',
    code: 'RINGI-M4',
    mode: 'public',
    dept: '自治体財政課起案',
    title: '自治体からの地域医療再生・特別起債枠（低利債）の案内',
    desc: '国の地域医療構想支援枠により、自治体経由で超低利（年利2.0%・48ヶ月返済）の特別起債枠が割り当てられました。設備更新や運転資金の厚み確保に活用できます。',
    isAvailable: (s) => s.turn >= 5,
    options: [
      {
        code: '案A',
        label: '特別起債 2,000万円を満額調達する',
        cost: 0,
        tags: [
          { type: 'pro', text: '即時：手元現金 +2,000万円' },
          { type: 'pro', text: '48ヶ月長期返済・超低利' },
          { type: 'warn', text: '借入残高 +2,000万（月返済 約42万+利）' }
        ],
        apply: (s) => {
          s.loans.push({ remaining: 2000, monthlyPrincipal: Math.ceil(2000 / 48) });
          s.cash += 2000;
          s.monthlyLoanInflow += 2000;
          return '地域医療再生・特別起債 2,000万円を調達しました（48ヶ月返済・超低利）。';
        }
      },
      {
        code: '案B',
        label: '特別起債 1,000万円のみ堅実に調達',
        cost: 0,
        tags: [
          { type: 'pro', text: '即時：手元現金 +1,000万円' },
          { type: 'warn', text: '借入残高 +1,000万（月返済 約21万+利）' }
        ],
        apply: (s) => {
          s.loans.push({ remaining: 1000, monthlyPrincipal: Math.ceil(1000 / 48) });
          s.cash += 1000;
          s.monthlyLoanInflow += 1000;
          return '地域医療再生・特別起債 1,000万円を調達しました（48ヶ月返済・超低利）。';
        }
      },
      {
        code: '案C',
        label: '起債残高を増やさず辞退する',
        cost: 0,
        tags: [
          { type: 'pro', text: '即時：財政規律評価 地域信頼度 +2' }
        ],
        apply: (s) => {
          s.publicTrust = clamp((s.publicTrust || 60) + 2, 0, 100);
          return '特別起債枠を辞退し、健全財政姿勢が評価されました（地域信頼度 +2）。';
        }
      }
    ]
  },
  // ========================================================================
  // Ver 2.0：事務長 vs 看護部長 意見対立（二者択一）イベント 4種
  // ========================================================================
  {
    id: 'exec_conflict_night_budget',
    code: 'RINGI-E1',
    isExecutiveConflict: true,
    dept: '事務長 vs 看護部長',
    title: '夜勤応援手当・残業予算の執行方針',
    desc: '病棟の夜勤負荷が高まる中、事務長は「残業・夜勤外注費の凍結によるキャッシュ防衛」を、看護部長は「夜勤応援手当の臨時支給による離職防止」を強く主張し、両者の意見が真っ向から対立しています。',
    isAvailable: (s) => s.turn >= 4,
    options: [
      {
        code: '案A（事務長案）',
        label: '残業・夜勤応援予算を凍結し現金を守る',
        cost: 0,
        tags: [
          { type: 'pro', text: '即時：経費節減 +120万円' },
          { type: 'pro', text: '事務長 忠誠 +10' },
          { type: 'con', text: '看護部長 忠誠 -10' },
          { type: 'con', text: '即時：疲労度 +6' }
        ],
        apply: (s) => {
          s.cash += 120;
          s.fatigue = clamp(s.fatigue + 6, 0, 100);
          adjustExecutiveLoyalty('admin', 10, '夜勤予算凍結の事務長案を採用');
          adjustExecutiveLoyalty('nursing', -10, '夜勤応援予算の凍結に反発');
          return '事務長案を採用し夜勤・残業予算を凍結（現金 +120万 / 疲労 +6 / 事務長 +10・看護部長 -10）。';
        }
      },
      {
        code: '案B（看護部長案）',
        label: '臨時夜勤応援手当を支給し現場を労う',
        cost: 150,
        tags: [
          { type: 'pro', text: '即時：疲労度 -10・医療の質 +1' },
          { type: 'pro', text: '看護部長 忠誠 +10' },
          { type: 'con', text: '即時：手当支給 150万円' },
          { type: 'con', text: '事務長 忠誠 -10' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue - 10, 0, 100);
          s.quality = clamp(s.quality + 1, 0, 100);
          adjustExecutiveLoyalty('nursing', 10, '夜勤応援手当の看護部長案を採用');
          adjustExecutiveLoyalty('admin', -10, '臨時手当の予算超過に懸念');
          return '看護部長案を採用し臨時夜勤応援手当を支給（費用 150万 / 疲労 -10・質 +1 / 看護部長 +10・事務長 -10）。';
        }
      }
    ]
  },
  {
    id: 'exec_conflict_bed_policy',
    code: 'RINGI-E2',
    isExecutiveConflict: true,
    dept: '事務長 vs 看護部長',
    title: '繁忙期の新規入院受入と病棟リフレッシュ方針',
    desc: '地域の入院需要が高まる繁忙期を迎えました。事務長は「救急・紹介の積極受入で増収を狙うべき」と主張し、看護部長は「計画的な病棟休息を入れなければ現場が崩壊する」と真っ向から反対しています。',
    isAvailable: (s) => s.turn >= 4,
    options: [
      {
        code: '案A（事務長案）',
        label: '繁忙期の積極受入で売上最大化を優先する',
        cost: 0,
        tags: [
          { type: 'pro', text: '2ヶ月間：収益 +150万/月・集患 +5%' },
          { type: 'pro', text: '事務長 忠誠 +10' },
          { type: 'con', text: '看護部長 忠誠 -10' },
          { type: 'con', text: '即時：疲労度 +7' }
        ],
        apply: (s) => {
          s.tempBuffs.push({
            id: 'exec_busy_push',
            name: '繁忙期・積極受入強化',
            monthsLeft: 2,
            demandBonus: 0.05,
            revenueBonus: 150
          });
          s.fatigue = clamp(s.fatigue + 7, 0, 100);
          adjustExecutiveLoyalty('admin', 10, '繁忙期増収の事務長案を採用');
          adjustExecutiveLoyalty('nursing', -10, '繁忙期の無理な受入強化に反発');
          return '事務長案を採用し繁忙期の積極受入を実施（2ヶ月間 収益+150万・集患+5% / 疲労 +7 / 事務長 +10・看護部長 -10）。';
        }
      },
      {
        code: '案B（看護部長案）',
        label: '病棟リフレッシュ休暇と安全点検を優先する',
        cost: 100,
        tags: [
          { type: 'pro', text: '即時：疲労度 -12・医療の質 +2' },
          { type: 'pro', text: '看護部長 忠誠 +10' },
          { type: 'con', text: '即時：代替調整費 100万円' },
          { type: 'con', text: '事務長 忠誠 -10' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue - 12, 0, 100);
          s.quality = clamp(s.quality + 2, 0, 100);
          adjustExecutiveLoyalty('nursing', 10, '病棟休息優先の看護部長案を採用');
          adjustExecutiveLoyalty('admin', -10, '繁忙期の機会損失と出費に不満');
          return '看護部長案を採用し病棟リフレッシュ休暇を実施（費用 100万 / 疲労 -12・質 +2 / 看護部長 +10・事務長 -10）。';
        }
      }
    ]
  },
  {
    id: 'exec_conflict_equip_spend',
    code: 'RINGI-E3',
    isExecutiveConflict: true,
    dept: '事務長 vs 看護部長',
    title: '老朽化した病棟看護支援機器の更新判断',
    desc: 'ナースコール連動端末や移乗支援機器の老朽化が進んでいます。看護部長は「省力化機器の一括更新で現場負担と事故リスクを減らすべき」と訴え、事務長は「既存機器の延命運用でキャッシュを温存すべき」と主張しています。',
    isAvailable: (s) => s.turn >= 5 && !s.completedDecisions.exec_conflict_equip_spend,
    options: [
      {
        code: '案A（事務長案）',
        label: '応急保守で延命しキャッシュを温存する',
        cost: 0,
        tags: [
          { type: 'pro', text: '即時支出 0円（資金温存）' },
          { type: 'pro', text: '事務長 忠誠 +10' },
          { type: 'con', text: '看護部長 忠誠 -10' },
          { type: 'con', text: '即時：疲労 +5・医療の質 -2' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue + 5, 0, 100);
          s.quality = clamp(s.quality - 2, 0, 100);
          adjustExecutiveLoyalty('admin', 10, '機器延命の事務長案を採用');
          adjustExecutiveLoyalty('nursing', -10, '老朽機器の更新見送りに失望');
          return '事務長案を採用し既存機器を延命運用（支出0円 / 疲労 +5・質 -2 / 事務長 +10・看護部長 -10）。';
        }
      },
      {
        code: '案B（看護部長案）',
        label: '省力化看護支援機器を一括更新する',
        cost: 350,
        tags: [
          { type: 'pro', text: '永続：月次疲労 -1・即時 質 +3' },
          { type: 'pro', text: '看護部長 忠誠 +10' },
          { type: 'con', text: '即時：更新費 350万円' },
          { type: 'con', text: '事務長 忠誠 -10' }
        ],
        apply: (s) => {
          s.decisionMods.fatigueMonthlyDelta -= 1;
          s.quality = clamp(s.quality + 3, 0, 100);
          s.completedDecisions.exec_conflict_equip_spend = true;
          adjustExecutiveLoyalty('nursing', 10, '省力化機器更新の看護部長案を採用');
          adjustExecutiveLoyalty('admin', -10, '予定外の設備投資に難色');
          return '看護部長案を採用し省力化看護支援機器を一括更新（費用 350万 / 永続月次疲労 -1・質 +3 / 看護部長 +10・事務長 -10）。';
        }
      }
    ]
  },
  {
    id: 'exec_conflict_nurse_agency',
    code: 'RINGI-E4',
    isExecutiveConflict: true,
    dept: '事務長 vs 看護部長',
    title: '急な欠員リスクに対する看護師緊急補充',
    desc: '病棟シフトの余裕が薄くなる中、看護部長は「高額な紹介会社を使ってでも即戦力看護師2名を緊急補充すべき」と要請。事務長は「割高な紹介手数料は利益を食うため内部シフトで乗り切るべき」と対立しています。',
    isAvailable: (s) => s.turn >= 5,
    options: [
      {
        code: '案A（事務長案）',
        label: '紹介会社を使わず内部シフトで乗り切る',
        cost: 0,
        tags: [
          { type: 'pro', text: '紹介手数料 0円（固定費増なし）' },
          { type: 'pro', text: '事務長 忠誠 +10' },
          { type: 'con', text: '看護部長 忠誠 -10' },
          { type: 'con', text: '即時：現場負荷 疲労 +8' }
        ],
        apply: (s) => {
          s.fatigue = clamp(s.fatigue + 8, 0, 100);
          adjustExecutiveLoyalty('admin', 10, '高額紹介回避の事務長案を採用');
          adjustExecutiveLoyalty('nursing', -10, '欠員補充見送りに強い不満');
          return '事務長案を採用し紹介会社発注を見送り（支出0円 / 疲労 +8 / 事務長 +10・看護部長 -10）。';
        }
      },
      {
        code: '案B（看護部長案）',
        label: '高額紹介会社で即戦力看護師2名を即時補充',
        cost: 240,
        tags: [
          { type: 'pro', text: '即時：看護師 +2名（公募待ちなし）' },
          { type: 'pro', text: '即時：疲労度 -5・看護部長 忠誠 +10' },
          { type: 'con', text: '即時：紹介料 240万円' },
          { type: 'con', text: '事務長 忠誠 -10' }
        ],
        apply: (s) => {
          s.staff.nurse += 2;
          s.fatigue = clamp(s.fatigue - 5, 0, 100);
          adjustExecutiveLoyalty('nursing', 10, '即戦力補充の看護部長案を採用');
          adjustExecutiveLoyalty('admin', -10, '高額紹介手数料の支出に反発');
          return '看護部長案を採用し即戦力看護師2名を即時補充（費用 240万 / 看護師 +2・疲労 -5 / 看護部長 +10・事務長 -10）。';
        }
      }
    ]
  }
];

export function pickDecisionEvent(s) {
  const candidates = DECISION_EVENTS.filter(
    (ev) =>
      ev.id !== s.lastDecisionId &&
      (!ev.mode || ev.mode === s.hospitalMode) &&
      (!ev.isAvailable || ev.isAvailable(s))
  );
  if (candidates.length === 0) return null;
  // 公立モードで独法化が未完了かつ条件達成時は出現確率を少し優遇（28%優先）
  if (isPublicMode(s) && !s.publicIndepCorp) {
    const indepEv = candidates.find((c) => c.id === 'pub_indep_corp');
    if (indepEv && Math.random() < 0.28) return indepEv;
  }
  // Ver 2.0：事務長 vs 看護部長の意見対立（二択）を適度に差し込む（連続は回避）
  const wasConflict = typeof s.lastDecisionId === 'string' && s.lastDecisionId.startsWith('exec_conflict_');
  if (s.turn >= 4 && !wasConflict) {
    const conflicts = candidates.filter((c) => c.isExecutiveConflict);
    if (conflicts.length > 0) {
      const execs = ensureExecutivesState(s);
      const tense = execs.admin.status !== 'normal' || execs.nursing.status !== 'normal';
      const chance = tense ? 0.32 : 0.22;
      if (Math.random() < chance) {
        return conflicts[Math.floor(Math.random() * conflicts.length)];
      }
    }
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}
