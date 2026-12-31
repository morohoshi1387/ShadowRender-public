/**
 * Background Renderer for After Effects
 * 
 * レンダーキューにチェックが入っているアイテムを aerender を使用してバックグラウンドでレンダリングします。
 */
(function (thisObj) {
    var SECTION_NAME = "ShadowRender";
    var SETTING_KEY_OUTPUT_PATH = "OutputPath";
    var SETTING_KEY_OUTPUT_LOG = "OutputLog";

    function buildUI(thisObj) {
        var win = (thisObj instanceof Panel) ? thisObj : new Window("palette", "BG Renderer", undefined, { resizeable: true });

        win.orientation = "column";
        win.alignChildren = ["fill", "top"];
        win.spacing = 10;
        win.margins = 16;

        var btnRender = win.add("button", undefined, "レンダリング開始");
        btnRender.alignment = ["left", "top"];

        btnRender.onClick = function () {
            executeBGRender(cbOutputLog.value);
        };

        var cbOutputLog = win.add("checkbox", undefined, "txtログを出力する");
        cbOutputLog.value = false;
        // 保存済みのチェック状態を復元します。初回はOFFのままにします。
        if (app.settings.haveSetting(SECTION_NAME, SETTING_KEY_OUTPUT_LOG)) {
            cbOutputLog.value = app.settings.getSetting(SECTION_NAME, SETTING_KEY_OUTPUT_LOG) === "true";
        }

        // 出力先指定セクション
        var pathGroup = win.add("group");
        pathGroup.orientation = "column";
        pathGroup.alignChildren = ["fill", "top"];
        pathGroup.spacing = 10;
        pathGroup.enabled = cbOutputLog.value;

        cbOutputLog.onClick = function () {
            pathGroup.enabled = cbOutputLog.value;
            app.settings.saveSetting(SECTION_NAME, SETTING_KEY_OUTPUT_LOG, cbOutputLog.value ? "true" : "false");
        };

        var btnBrowse = pathGroup.add("button", undefined, "出力フォルダを選択");
        btnBrowse.alignment = ["left", "top"];

        var stPath = pathGroup.add("statictext", undefined, "", { multiline: true });
        stPath.alignment = ["fill", "top"];
        stPath.preferredSize.width = 500;
        stPath.preferredSize.height = 40; // パスが長い場合に備えて高さを確保

        // 設定の読み込み
        var savedPath = "";
        if (app.settings.haveSetting(SECTION_NAME, SETTING_KEY_OUTPUT_PATH)) {
            savedPath = app.settings.getSetting(SECTION_NAME, SETTING_KEY_OUTPUT_PATH);
            stPath.text = savedPath;
        }

        btnBrowse.onClick = function () {
            var defaultFolder = (stPath.text !== "") ? new Folder(stPath.text) : Folder.desktop;
            var selFolder = defaultFolder.selectDlg("出力先フォルダを選択してください");
            if (selFolder) {
                stPath.text = selFolder.fsName;
                // 設定の保存
                app.settings.saveSetting(SECTION_NAME, SETTING_KEY_OUTPUT_PATH, selFolder.fsName);
            }
        };

        win.layout.layout(true);
        return win;
    }

    /**
     * 日付を YYYY/MM/DD 形式で取得する (0埋めあり)
     */
    function getFormattedDate() {
        var now = new Date();
        var y = now.getFullYear();
        var m = ("0" + (now.getMonth() + 1)).slice(-2);
        var d = ("0" + now.getDate()).slice(-2);
        return y + "/" + m + "/" + d;
    }

    /**
     * レンダリング情報をテキストファイルに出力する
     * レンダーキューでチェックが入っているアイテムを対象とする
     */
    function outputRenderLog() {
        var proj = app.project;
        var rq = proj.renderQueue;

        if (!proj.file) {
            return;
        }

        // 保存先の決定 (設定があればそれを使用、なければプロジェクトと同じフォルダ)
        var outputDir;
        if (app.settings.haveSetting(SECTION_NAME, SETTING_KEY_OUTPUT_PATH)) {
            outputDir = app.settings.getSetting(SECTION_NAME, SETTING_KEY_OUTPUT_PATH);
        } else {
            outputDir = proj.file.parent.fsName;
        }

        var logCount = 0;

        // レンダーキューのアイテムを走査
        for (var i = 1; i <= rq.numItems; i++) {
            var item = rq.item(i);

            // チェックが入っている（Queued）アイテムのみ処理
            if (item.status === RQItemStatus.QUEUED) {
                var comp = item.comp;
                var logBaseName = comp.name; // コンポジション名をそのまま使用

                // 尺の計算: 総フレーム数を24で割り、小数点以下を切り捨て
                var totalFrames = Math.round(comp.duration * comp.frameRate);
                var durationSec = Math.floor(totalFrames / 24);
                var dateStr = getFormattedDate();

                var logContent = logBaseName + "\r\n" + durationSec + "\r\n" + dateStr;

                // ファイル名の生成 (不適切な文字をアンダースコアに置換)
                var sanitizedLogName = logBaseName.replace(/[\\\/:\*\?"<>|]/g, "_");
                var logFile = new File(outputDir + "/" + sanitizedLogName + ".txt");

                try {
                    logFile.open("w");
                    logFile.encoding = "UTF-8";
                    logFile.write(logContent);
                    logFile.close();
                    logCount++;
                } catch (e) {
                    $.writeln("Log output error for " + logBaseName + ": " + e.toString());
                }
            }
        }
    }

    function executeBGRender(shouldOutputLog) {
        var proj = app.project;

        // ログ出力を有効にした場合のみ、出力先の指定を確認します。
        if (shouldOutputLog && !app.settings.haveSetting(SECTION_NAME, SETTING_KEY_OUTPUT_PATH)) {
            alert("ログの出力先が指定されていません。");
            return;
        }

        try {
            // プロジェクトの保存確認
            if (!proj.file) {
                alert("プロジェクトを一度保存してから実行してください。");
                var targetFile = File.saveDialog("プロジェクトを保存");
                if (targetFile) {
                    proj.save(targetFile);
                } else {
                    return;
                }
            } else {
                proj.save();
            }

            // レンダリング情報のテキスト出力
            if (shouldOutputLog) {
                outputRenderLog();
            }

            // レンダーキュー内のコンポジション名チェック
            // ひとつでも末尾が「-00」であればレンダリングをスキップ
            var skipRendering = false;
            var rqItems = proj.renderQueue.numItems;
            for (var j = 1; j <= rqItems; j++) {
                var rqItem = proj.renderQueue.item(j);
                if (rqItem.status === RQItemStatus.QUEUED) {
                    var compName = rqItem.comp.name;
                    // 末尾が「-00」で終わるかチェック
                    // ユーザー定義ルールに基づき、正規表現の動作は別途検証済み: / -00$ /
                    if (compName.slice(-3) === "-00") {
                        skipRendering = true;
                        break;
                    }
                }
            }

            if (skipRendering) {
                alert(shouldOutputLog ? "ログを出力しました。" : "レンダリングをスキップしました。");
                return;
            }

            // aerenderのパス
            var aePath = Folder.decode(Folder.appPackage.fsName);
            var aerenderPath = aePath + "\\aerender.exe";
            var aerenderFile = new File(aerenderPath);

            if (!aerenderFile.exists) {
                aerenderPath = aePath + "/aerender";
                aerenderFile = new File(aerenderPath);
                if (!aerenderFile.exists) {
                    throw new Error("SR_002: aerender executable not found at " + aerenderPath);
                }
            }

            var projectPath = proj.file.fsName;

            // 作業フォルダの設定 ( Folder.userData を使用)
            var workFolder = new Folder(Folder.userData.fsName + "/ShadowRender");
            if (!workFolder.exists) workFolder.create();

            var lockFolderPath = workFolder.fsName + "\\render.lock";
            var pythonPath = workFolder.fsName + "\\shadow_render_queued.pyw";
            var pythonFile = new File(pythonPath);

            // Python用にパスのエスケープ処理
            var aerenderPathPy = aerenderPath.replace(/\\/g, "\\\\");
            var projectPathPy = projectPath.replace(/\\/g, "\\\\");
            var lockFolderPathPy = lockFolderPath.replace(/\\/g, "\\\\");

            pythonFile.open("w");
            pythonFile.encoding = "UTF-8";

            pythonFile.writeln('import os');
            pythonFile.writeln('import sys');
            pythonFile.writeln('import time');
            pythonFile.writeln('import subprocess');
            pythonFile.writeln('import ctypes'); // Windows用メッセージボックス表示のため
            pythonFile.writeln('');

            // エラー表示関数 (Windows MessageBox)
            pythonFile.writeln('def show_error(code, message):');
            pythonFile.writeln('    ctypes.windll.user32.MessageBoxW(0, f"Error Code: {code}\\n\\n{message}", "ShadowRender Error", 0x10)');
            pythonFile.writeln('');

            // デバッグログ出力設定
            pythonFile.writeln('log_path = os.path.join(os.path.dirname(__file__), "shadow_render_debug.log")');
            pythonFile.writeln('sys.stdout = open(log_path, "w", encoding="utf-8")');
            pythonFile.writeln('sys.stderr = sys.stdout');
            pythonFile.writeln('print("Script Start")');
            pythonFile.writeln('');

            pythonFile.writeln('try:');
            // 設定
            pythonFile.writeln('    lock_dir = "' + lockFolderPathPy + '"');
            pythonFile.writeln('    aerender_path = "' + aerenderPathPy + '"');
            pythonFile.writeln('    project_path = "' + projectPathPy + '"');
            pythonFile.writeln('    print(f"Aerender Path: {aerender_path}")');
            pythonFile.writeln('    print(f"Project Path: {project_path}")');
            pythonFile.writeln('');

            // ロック取得
            pythonFile.writeln('    print("Acquiring lock...")');
            pythonFile.writeln('    retry_count = 0');
            pythonFile.writeln('    # タイムアウト設定 (例: 24時間待機 - 事実上の無限待機だが、ハング防止のためカウントは持つ)');
            pythonFile.writeln('    # 1秒 * 86400 = 24時間');
            pythonFile.writeln('    MAX_RETRIES = 86400');
            pythonFile.writeln('    while True:');
            pythonFile.writeln('        try:');
            pythonFile.writeln('            os.mkdir(lock_dir)');
            pythonFile.writeln('            break');
            pythonFile.writeln('        except:');
            pythonFile.writeln('            time.sleep(1)');
            pythonFile.writeln('            retry_count += 1');
            pythonFile.writeln('            if retry_count > MAX_RETRIES:');
            pythonFile.writeln('                 raise Exception("Lock Acquisition Timeout (Previous process hung?)")');
            pythonFile.writeln('    print("Lock acquired")');
            pythonFile.writeln('');

            // aerender実行 (ウィンドウ非表示)
            pythonFile.writeln('    startupinfo = subprocess.STARTUPINFO()');
            pythonFile.writeln('    startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW');
            pythonFile.writeln('    startupinfo.wShowWindow = 0 # SW_HIDE');
            pythonFile.writeln('');

            pythonFile.writeln('    cmd = [aerender_path, "-project", project_path]');
            pythonFile.writeln('    print(f"Executing: {cmd}")');
            pythonFile.writeln('    result = subprocess.run(cmd, startupinfo=startupinfo, capture_output=True, text=True)');
            pythonFile.writeln('    print(f"Return Code: {result.returncode}")');
            pythonFile.writeln('    print(f"STDOUT: {result.stdout}")');
            pythonFile.writeln('    print(f"STDERR: {result.stderr}")');
            pythonFile.writeln('');

            pythonFile.writeln('    if result.returncode != 0:');
            pythonFile.writeln('        raise Exception(f"Aerender execution failed with code {result.returncode}")');

            // ロック解除
            pythonFile.writeln('    try:');
            pythonFile.writeln('        os.rmdir(lock_dir)');
            pythonFile.writeln('        print("Lock released")');
            pythonFile.writeln('    except Exception as e:');
            pythonFile.writeln('        print(f"Failed to release lock: {e}")');
            pythonFile.writeln('        show_error("SR_004", f"Warning: Failed to release lock file.\\n{e}")');

            pythonFile.writeln('except Exception as main_e:');
            pythonFile.writeln('    print(f"Critical Error: {main_e}")');
            pythonFile.writeln('    show_error("SR_999", f"Unexpected Background Error:\\n{main_e}")');
            pythonFile.writeln('    # エラー時もロック解除を試みる');
            pythonFile.writeln('    try:');
            pythonFile.writeln('        if os.path.exists(lock_dir):');
            pythonFile.writeln('            os.rmdir(lock_dir)');
            pythonFile.writeln('    except:');
            pythonFile.writeln('        pass');

            pythonFile.writeln('sys.stdout.close()');

            pythonFile.close();

            try {
                if (pythonFile.execute()) {
                    alert("バックグラウンドでのレンダリングを開始しました。");
                } else {
                    throw new Error("Failed to execute python script (Association check failed)");
                }
            } catch (e) {
                throw new Error("SR_003: Python Execution Error - " + e.toString());
            }

        } catch (e) {
            alert("予期せぬエラーが発生しました。\nError Code: SR_001\n" + e.toString());
        }
    }

    var myPanel = buildUI(thisObj);
    if (myPanel instanceof Window) {
        myPanel.center();
        myPanel.show();
    }
})(this);
