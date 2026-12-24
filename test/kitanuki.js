const assert = require('assert');

const Majiang = require('../dev/');

let MSG = [];

class Player {
    constructor(id, reply = []) {
        this._id    = id;
        this._reply = reply;
    }
    action(msg, callback) {
        MSG[this._id] = msg;
        if (callback) callback(this._reply.shift());
    }
}

class View {
    kaiju  (param) { this._param = { kaiju:   param } }
    redraw (param) { this._param = { redraw:  param } }
    update (param) { this._param = { update:  param } }
    say (...param) { this._say   = param              }
    summary(param) { this._param = { summary: param } }
}

// 三人戦(北抜きあり)の同期対局を初期化する。test/game.js の init_game の3人版。
function init_sanma(param = {}) {

    const players = [0,1,2].map(id => new Player(id));
    const rule = param.rule || Majiang.rule({ '北抜きあり': true, '場数': 1 });
    const game = new Majiang.Game(players, param.callback, rule);

    game.view = new View();
    game._sync = true;
    game.kaiju(param.qijia != null ? param.qijia : 0);
    game.qipai();

    if (param.shoupai) {
        for (let l = 0; l < 3; l++) {
            if (! param.shoupai[l]) continue;
            let paistr = param.shoupai[l];
            if (paistr == '_') paistr = '_'.repeat(13);
            game.model.shoupai[l] = Majiang.Shoupai.fromString(paistr);
        }
    }
    if (param.zimo) {
        let pai = game.model.shan._pai;
        for (let i = 0; i < param.zimo.length; i++) {
            pai[pai.length - 1 - i] = param.zimo[i];
        }
    }
    return game;
}

function set_reply(game, reply) {
    for (let l = 0; l < 3; l++) {
        let id = game.model.player_id[l];
        game._players[id]._reply = [reply[l]];
    }
}

function last_paipu(game, i = 0) {
    let log = game._paipu.log[game._paipu.log.length - 1];
    return log[log.length - 1 + i];
}

suite('三人戦の途中流局', ()=>{
    test('第一巡の九種九牌は宣言可能', ()=>{
        const game = init_sanma({ shoupai: ['m19p19s19z1234455'], zimo: ['p2'] });
        game.zimo();
        assert.ok(game.allow_pingju());
    });

    test('四開槓は複数人の槓の場合のみ流局', ()=>{
        for (const counts of [[4,0,0], [2,1,1]]) {
            const game = init_sanma({ zimo: ['p2'] });
            game.zimo();
            game._n_gang = counts;
            game.dapai('p2_');
            game.next();
            if (counts[0] == 4) assert.ok(last_paipu(game).zimo);
            else assert.equal(last_paipu(game).pingju.name, '四開槓');
        }
    });

    for (const discard of ['z1_', 'z1_*']) {
        test(discard.endsWith('*') ? '全員立直でも続行' : '三人の同風連打でも続行', ()=>{
            const game = init_sanma({
                shoupai: ['m111p123456s7899', 'm999p789s1234567', 'p111234567s2345'],
                zimo: ['z1', 'z1', 'z1']
            });
            game.zimo();
            for (let i = 0; i < 3; i++) {
                game.dapai(discard);
                game.next();
            }
            assert.equal(last_paipu(game).zimo.l, 0);
            assert.equal(game.model.lizhibang, discard.endsWith('*') ? 3 : 0);
        });
    }
});

suite('三人戦の立直・副露の回帰テスト', ()=>{
    for (const abortiveDraw of [true, false]) {
        test('合法な三人全員の立直は続行 (途中流局あり=' + abortiveDraw + ')', ()=>{
            const game = init_sanma({
                rule: Majiang.rule({'北抜きあり': true, '途中流局あり': abortiveDraw}),
                shoupai: ['p123456789s111z1', 'p111s123456789z2', 'p222333444s222z3'],
                zimo: ['z5','z6','z7','p9']
            });
            const points = game.model.defen.slice();
            set_reply(game, [{dapai:'z5_*'}, {}, {}]);
            game.zimo();
            for (let l = 0; l < 3; l++) {
                assert.ok(game.allow_lizhi('z' + (5 + l) + '_'), '合法な立直');
                game.next();
                assert.equal(last_paipu(game).dapai.p, 'z' + (5 + l) + '_*');
                if (l < 2) {
                    const reply = [{}, {}, {}];
                    reply[l + 1] = {dapai:'z' + (6 + l) + '_*'};
                    set_reply(game, reply);
                }
                game.next();
            }
            assert.deepEqual(last_paipu(game).zimo, {l:0, p:'p9'});
            assert.equal(game.model.lizhibang, 3);
            assert.deepEqual(game.model.defen, points.map(p=>p - 1000));
            assert.ok(game.model.shoupai.every(s=>s.lizhi));
        });
    }

    test('立直宣言牌を未立直の相手がポンでき、一発は消える', ()=>{
        const game = init_sanma({
            shoupai: ['p123456789s111z1','m1199p123s123z556','_'],
            zimo: ['z5']
        });
        const points = game.model.defen[0];
        set_reply(game, [{dapai:'z5_*'}, {}, {}]);
        game.zimo();
        set_reply(game, [{}, {fulou:'z555='}, {}]);
        game.next();
        assert.deepEqual(game.get_peng_mianzi(1), ['z555=']);
        assert.ok(game._yifa[0]);
        game.next();
        assert.deepEqual(last_paipu(game).fulou, {l:1, m:'z555='});
        assert.ok(game.model.shoupai[0].lizhi);
        assert.equal(game.model.defen[0], points - 1000);
        assert.equal(game.model.lizhibang, 1);
        assert.ok(!game._yifa[0]);
        assert.equal(game.model.lunban, 1);
    });

    test('立直済みの本人による違法なポン応答は拒否される', ()=>{
        const game = init_sanma({
            shoupai: ['p123456789z5566','m1199p123s123z123','_'],
            zimo: ['z7','z5','p9']
        });
        set_reply(game, [{dapai:'z7_*'}, {}, {}]);
        game.zimo();
        game.next();
        set_reply(game, [{}, {dapai:'z5_'}, {}]);
        game.next();
        set_reply(game, [{fulou:'z555+'}, {}, {}]);
        game.next();
        const unlocked = Majiang.Shoupai.fromString('p123456789z5566');
        assert.deepEqual(unlocked.get_peng_mianzi('z5+'), ['z555+']);
        assert.deepEqual(game.get_peng_mianzi(0), []);
        game.next();
        assert.deepEqual(last_paipu(game).zimo, {l:2, p:'p9'});
        assert.deepEqual(game.model.shoupai[0]._fulou, []);
        assert.ok(game.model.shoupai[0].lizhi);
    });
    test('他家の北抜きで立直者の一発が消え、補充後も同じ手番', ()=>{
        const game = init_sanma({
            shoupai: ['p123456789s111z1','m1199p123s123z556','_'],
            zimo: ['z5','z4','p9','s9']
        });
        set_reply(game, [{dapai:'z5_*'}, {}, {}]);
        game.zimo();
        game.next();
        set_reply(game, [{}, {nuki:'z4'}, {}]);
        game.next();
        assert.ok(game._yifa[0]);
        assert.equal(game.model.lunban, 1);
        const paishu = game.model.shan.paishu;
        set_reply(game, [{}, {dapai:'p9_'}, {}]);
        game.next();
        assert.deepEqual(last_paipu(game, -1).kitanuki, {l:1, n:1});
        assert.deepEqual(last_paipu(game).nukizimo, {l:1, p:'p9'});
        assert.equal(game.model.shan.paishu, paishu - 1);
        assert.equal(game.model.lunban, 1);
        assert.ok(!game._yifa[0]);
        assert.ok(game.model.shoupai[0].lizhi);
        game.next();
        assert.deepEqual(last_paipu(game).dapai, {l:1, p:'p9_'});
        game.next();
        assert.deepEqual(last_paipu(game).zimo, {l:2, p:'s9'});
    });
});

suite('Majiang.Game 北抜き', ()=>{

    suite('Shoupai.kitanuki()', ()=>{
        test('北が1枚抜かれツモ牌の同一性が消えること', ()=>{
            const shoupai = Majiang.Shoupai.fromString('m123p456s789z111');
            shoupai.zimo('z4');
            assert.equal(shoupai._bingpai.z[4], 1);
            shoupai.kitanuki();
            assert.equal(shoupai._bingpai.z[4], 0);
            assert.equal(shoupai._zimo, null);
        });
        test('リーチ後は抜けないこと', ()=>{
            const shoupai = Majiang.Shoupai.fromString('m123p456s789z111');
            shoupai.zimo('z4');
            shoupai.dapai('z4*');
            shoupai.zimo('z4');
            assert.throws(()=>shoupai.kitanuki());
        });
        test('北がなければ抜けないこと', ()=>{
            const shoupai = Majiang.Shoupai.fromString('m123p456s789z111');
            shoupai.zimo('m1');
            assert.throws(()=>shoupai.kitanuki());
        });
    });

    suite('allow_kitanuki()', ()=>{
        test('北抜きありのルールで北を引けば許可されること', ()=>{
            const game = init_sanma({ shoupai: ['m123p456s789z11','_','_'],
                                      zimo:   ['z4'] });
            game.zimo();
            assert.ok(game.allow_kitanuki());
        });
        test('ルール無効では許可されないこと', ()=>{
            const game = init_sanma({ rule: Majiang.rule({ '場数': 1 }),
                                      shoupai: ['m123p456s789z11','_','_'],
                                      zimo:   ['z4'] });
            game.zimo();
            assert.ok(! game.allow_kitanuki());
        });
        test('北がなければ許可されないこと', ()=>{
            const game = init_sanma({ shoupai: ['m123p456s789z11','_','_'],
                                      zimo:   ['m9'] });
            game.zimo();
            assert.ok(! game.allow_kitanuki());
        });
        test('リーチ後は許可されないこと', ()=>{
            const game = init_sanma({ shoupai: ['m123p456s789z114','_','_'],
                                      zimo:   ['z4','m9'] });
            game.zimo();
            // 聴牌形にしてリーチ: z1雀頭+m123p456s789でz1待ちではないので
            // ここでは強制的にlizhi状態を作って検証する
            game.model.shoupai[0]._lizhi = true;
            assert.ok(! game.allow_kitanuki());
        });
        test('山がなければ許可されないこと', ()=>{
            const game = init_sanma({ shoupai: ['m123p456s789z11','_','_'],
                                      zimo:   ['z4'] });
            game.zimo();
            while (game.model.shan.paishu > 0) game.model.shan.zimo();
            assert.ok(! game.allow_kitanuki());
        });
    });

    suite('kitanuki() / nukizimo()', ()=>{
        test('北抜き宣言で北が抜かれ補充ツモ後も同じ手番が続くこと', ()=>{
            const game = init_sanma({ shoupai: ['m123p456s789z11','_','_'],
                                      zimo:   ['z4','p1'] });
            game.zimo();            // 東家が z4 をツモる
            assert.equal(game.model.lunban, 0);
            const paishu = game.model.shan.paishu;
            game.kitanuki();
            // nukizimo までは同期で一気に進む
            assert.equal(game.model.nuki[0], 1);
            assert.equal(game.model.shoupai[0]._bingpai.z[4], 0);
            assert.equal(game.model.lunban, 0, '手番は進まない');
            assert.equal(game.model.shan.paishu, paishu - 1, '補充で山が1枚減る');
            assert.ok(game.model.shoupai[0]._zimo, '補充ツモ牌がある');
        });
        test('牌譜に kitanuki と nukizimo が記録されること', ()=>{
            const game = init_sanma({ shoupai: ['m123p456s789z11','_','_'],
                                      zimo:   ['z4','p1'] });
            game.zimo();
            game.kitanuki();
            assert.equal(last_paipu(game).nukizimo.l, 0);
            assert.equal(last_paipu(game).nukizimo.p, 'p1');
            assert.equal(last_paipu(game, -1).kitanuki.l, 0);
            assert.equal(last_paipu(game, -1).kitanuki.n, 1);
        });
        test('nukizimoは本人以外に伏せられること', ()=>{
            const game = init_sanma({ shoupai: ['m123p456s789z11','_','_'],
                                      zimo:   ['z4','p1'] });
            game.zimo();
            game.kitanuki();
            for (let l = 0; l < 3; l++) {
                let id = game.model.player_id[l];
                if (l == 0) assert.equal(MSG[id].nukizimo.p, 'p1');
                else        assert.equal(MSG[id].nukizimo.p, '');
            }
        });
        test('連続して北抜きできること', ()=>{
            const game = init_sanma({ shoupai: ['m123p456s789z114','_','_'],
                                      zimo:   ['p1','p2'] });
            game.zimo();            // z4x2 を保持した状態で p1 をツモる想定に修正
            // 手牌に北2枚ある状態で開始
            game.model.shoupai[0] = Majiang.Shoupai.fromString('m123p456s789z44');
            game.model.shoupai[0].zimo('p1');
            assert.ok(game.allow_kitanuki());
            game.kitanuki();
            assert.equal(game.model.nuki[0], 1);
            // 補充ツモ(p2)後もまだ北が残っていれば再度宣言できる
            assert.ok(game.allow_kitanuki());
            game.kitanuki();
            assert.equal(game.model.nuki[0], 2);
        });
    });

    suite('reply_zimo() での宣言処理', ()=>{
        test('nuki応答で北抜きが実行されること', ()=>{
            const game = init_sanma({ shoupai: ['m123p456s789z11','_','_'],
                                      zimo:   ['z4','p1','p2'] });
            set_reply(game, [{ nuki: 'z4' }, {}, {}]);
            game.zimo();
            game.reply_zimo();
            assert.equal(game.model.nuki[0], 1);
            assert.equal(last_paipu(game).nukizimo.p, 'p1');
        });
        test('宣言できない状況のnuki応答は自動打牌に倒れること', ()=>{
            const game = init_sanma({ rule: Majiang.rule({ '場数': 1 }),
                                      shoupai: ['m123p456s789z11','_','_'],
                                      zimo:   ['z4'] });
            set_reply(game, [{ nuki: 'z4' }, {}, {}]);
            game.zimo();
            game.reply_zimo();
            assert.equal(game.model.nuki[0], 0);
            assert.ok(last_paipu(game).dapai, '北抜きされず打牌に進む');
        });
    });

    suite('点数計算', ()=>{
        test('北抜き1枚で抜きドラ1翻が加算されること', ()=>{
            // 断么九の聴牌形(13枚、2-8のみ): m234m456p456s678 + s5単騎、 s5ツモで和了
            const game = init_sanma({ shoupai: ['m234m456p456s678s5','_','_'],
                                      zimo:   ['s5'] });
            game._diyizimo = false;   // 第一巡のままだと天和扱いになるため進める
            game.model.shan._baopai = ['z1']; // 通常ドラが手牌に入らないよう固定
            game.model.nuki[0] = 1;
            set_reply(game, [{ hule: '-' }, {}, {}]);
            game.zimo();
            game.reply_zimo();
            const hule = last_paipu(game).hule;
            assert.ok(hule, '和了できること');
            const nukidora = hule.hupai.find(h => h.name == '抜きドラ');
            assert.ok(nukidora, '抜きドラが役一覧にあること');
            assert.equal(nukidora.fanshu, 1);
            assert.equal(hule.nuki, 1, '牌譜に抜き数が記録されること');
            assert.ok(hule.hupai.some(h => h.name == '断幺九'), '断么九が成立していること');
            // 門前清自摸和1 + 断么九1 + 抜きドラ1 = 3翻
            assert.equal(hule.fanshu, 3);
        });
        test('抜きドラは役満の翻数には影響しないこと', ()=>{
            // 国士無双の聴牌形: m19p19s19z1234567 - z1待ち(13面待ちでなく単純化)
            const game = init_sanma({ shoupai: ['m19p19s19z123456z7','_','_'],
                                      zimo:   ['z7'] });
            game._diyizimo = false;
            game.model.nuki[0] = 2;
            set_reply(game, [{ hule: '-' }, {}, {}]);
            game.zimo();
            game.reply_zimo();
            const hule = last_paipu(game).hule;
            assert.ok(hule, '和了できること');
            assert.ok(hule.damanguan, '役満であること');
            assert.ok(! hule.hupai.find(h => h.name == '抜きドラ'), '役満に抜きドラは載らない');
        });
        test('役なしでは抜きドラだけでは和了できないこと', ()=>{
            // 役のない形: 中張牌バラバラでシャンテン-1になるよう調整
            // m123p456s789z111 + z1 は役なし(リーチなし・状況役なし)
            const game = init_sanma({ shoupai: ['m123p456s789z11','_','_'],
                                      zimo:   ['z1'] });
            game.zimo();
            game.model.nuki[0] = 2;
            assert.ok(! game.allow_hule(), '役なしなら和了できない');
        });
    });

    suite('一発・天和との相互作用', ()=>{
        test('北抜きで一発権利が消えること', ()=>{
            const game = init_sanma({ shoupai: ['m123p456s789z11','_','_'],
                                      zimo:   ['z4','p1'] });
            game._yifa = [1,1,1];
            game.zimo();
            game.kitanuki();
            assert.deepEqual(game._yifa, [0,0,0]);
        });
    });
});
