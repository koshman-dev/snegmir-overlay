using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("SnegmirSetup")]
[assembly: AssemblyDescription("Установщик-загрузчик SnegmirOverlay для RequiemBase")]
[assembly: AssemblyProduct("SnegmirOverlay")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace SnegmirSetup
{
    internal static class Config
    {
        public const string UpdateApiUrl = "https://requiembase.ru/api/v1/mod/update?current=0.0.0";
        public const string DefaultRepoUrl = "https://github.com/koshman-dev/snegmir-overlay";
        public const string AppFolderName = "SnegmirOverlay";
        public const string ExeName = "SnegmirOverlay.exe";
        public const string UninstallRegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\SnegmirOverlay";
    }

    internal sealed class ReleaseMeta
    {
        public string Version;
        public string Sha256;
        public long Size;
        public string RepoUrl;
        public string DownloadUrl;
        public string Notes;
    }

    internal sealed class SetupForm : Form
    {
        private readonly Label _titleLabel;
        private readonly Label _subtitleLabel;
        private readonly Label _statusLabel;
        private readonly ProgressBar _progressBar;
        private readonly CheckBox _desktopShortcutCheck;
        private readonly CheckBox _launchAfterCheck;
        private readonly Button _installBtn;
        private readonly Button _closeBtn;

        private readonly string _localZipOverride;
        private readonly string _shaOverride;
        private bool _busy;

        public SetupForm(string localZipOverride, string shaOverride)
        {
            _localZipOverride = localZipOverride;
            _shaOverride = shaOverride;

            Text = "Установка SnegmirOverlay";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(470, 290);
            BackColor = Color.FromArgb(14, 16, 22);
            ForeColor = Color.FromArgb(244, 244, 245);
            Font = new Font("Segoe UI", 9.5f);

            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            _titleLabel = new Label
            {
                Text = "SnegmirOverlay — установщик",
                Font = new Font("Segoe UI Semibold", 13.5f),
                ForeColor = Color.FromArgb(168, 204, 240),
                Location = new Point(22, 18),
                Size = new Size(426, 28)
            };

            _subtitleLabel = new Label
            {
                Text = "Установка без прав администратора в %LocalAppData%\\SnegmirOverlay\\app\\\nНастройки, токен и голосовая модель хранятся отдельно в data\\.",
                ForeColor = Color.FromArgb(161, 161, 170),
                Location = new Point(22, 50),
                Size = new Size(426, 38)
            };

            _desktopShortcutCheck = new CheckBox
            {
                Text = "Создать ярлык на рабочем столе",
                Checked = true,
                ForeColor = ForeColor,
                Location = new Point(24, 100),
                Size = new Size(420, 22)
            };

            _launchAfterCheck = new CheckBox
            {
                Text = "Запустить SnegmirOverlay после установки",
                Checked = true,
                ForeColor = ForeColor,
                Location = new Point(24, 126),
                Size = new Size(420, 22)
            };

            _statusLabel = new Label
            {
                Text = "Готово к установке. Актуальная версия будет загружена с проверкой SHA-256.",
                ForeColor = Color.FromArgb(212, 212, 216),
                Location = new Point(22, 160),
                Size = new Size(426, 36)
            };

            _progressBar = new ProgressBar
            {
                Location = new Point(22, 202),
                Size = new Size(426, 18),
                Minimum = 0,
                Maximum = 100,
                Value = 0
            };

            _installBtn = new Button
            {
                Text = "Установить",
                Location = new Point(236, 236),
                Size = new Size(124, 34),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(52, 95, 145),
                ForeColor = Color.White,
                Cursor = Cursors.Hand
            };
            _installBtn.FlatAppearance.BorderColor = Color.FromArgb(120, 170, 220);
            _installBtn.Click += async (s, e) => await RunInstallAsync();

            _closeBtn = new Button
            {
                Text = "Закрыть",
                Location = new Point(368, 236),
                Size = new Size(80, 34),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(30, 33, 44),
                ForeColor = Color.FromArgb(212, 212, 216),
                Cursor = Cursors.Hand
            };
            _closeBtn.FlatAppearance.BorderColor = Color.FromArgb(63, 68, 84);
            _closeBtn.Click += (s, e) => Close();

            Controls.AddRange(new Control[]
            {
                _titleLabel, _subtitleLabel, _desktopShortcutCheck, _launchAfterCheck,
                _statusLabel, _progressBar, _installBtn, _closeBtn
            });
        }

        private void SetStatus(string text, int progress = -1)
        {
            if (InvokeRequired)
            {
                BeginInvoke((Action)(() => SetStatus(text, progress)));
                return;
            }
            _statusLabel.Text = text;
            if (progress >= 0 && progress <= 100)
            {
                _progressBar.Value = progress;
            }
        }

        private async Task RunInstallAsync()
        {
            if (_busy) return;
            _busy = true;
            _installBtn.Enabled = false;
            _desktopShortcutCheck.Enabled = false;
            _launchAfterCheck.Enabled = false;

            string tempRoot = Path.Combine(Path.GetTempPath(), "SnegmirSetup-" + Guid.NewGuid().ToString("N").Substring(0, 8));
            try
            {
                Directory.CreateDirectory(tempRoot);
                string baseDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    Config.AppFolderName
                );
                string appDir = Path.Combine(baseDir, "app");
                string dataDir = Path.Combine(baseDir, "data");
                Directory.CreateDirectory(appDir);
                Directory.CreateDirectory(dataDir);

                string zipPath;
                string expectedSha;
                string versionLabel;

                if (!string.IsNullOrEmpty(_localZipOverride))
                {
                    if (!File.Exists(_localZipOverride))
                    {
                        throw new Exception("Локальный архив не найден: " + _localZipOverride);
                    }
                    zipPath = _localZipOverride;
                    expectedSha = (_shaOverride ?? "").Trim().ToLowerInvariant();
                    versionLabel = "local";
                    SetStatus("Проверка локального пакета…", 35);
                }
                else
                {
                    SetStatus("Получение информации о последнем релизе RequiemBase…", 5);
                    var meta = await Task.Run(() => FetchReleaseMeta());
                    versionLabel = meta.Version;
                    expectedSha = meta.Sha256;

                    zipPath = Path.Combine(tempRoot, "SnegmirOverlay-" + meta.Version + "-win-x64.zip");
                    SetStatus("Скачивание SnegmirOverlay " + meta.Version + "…", 10);
                    await DownloadFileAsync(meta.DownloadUrl, zipPath, meta.Size);
                }

                SetStatus("Проверка контрольной суммы SHA-256…", 78);
                string actualSha = await Task.Run(() => ComputeSha256(zipPath));
                if (string.IsNullOrEmpty(expectedSha) || !Regex.IsMatch(expectedSha, "^[0-9a-f]{64}$"))
                {
                    throw new Exception("Не получена контрольная сумма SHA-256 релиза — установка отменена.");
                }
                if (!string.Equals(expectedSha, actualSha, StringComparison.OrdinalIgnoreCase))
                {
                    throw new Exception("Контрольная сумма SHA-256 не совпала! Установка отменена из соображений безопасности.");
                }

                SetStatus("Завершение запущенных экземпляров SnegmirOverlay…", 82);
                await Task.Run(() => StopRunningOverlay());

                SetStatus("Распаковка файлов в " + appDir + "…", 86);
                await Task.Run(() => ExtractPackage(zipPath, tempRoot, appDir));

                SetStatus("Создание ярлыков и регистрация удаления…", 95);
                string exePath = Path.Combine(appDir, Config.ExeName);
                if (!File.Exists(exePath))
                {
                    throw new Exception("После распаковки не найден " + Config.ExeName);
                }

                string uninstallerPath = Path.Combine(baseDir, "Uninstall.exe");
                try
                {
                    if (!string.Equals(Application.ExecutablePath, uninstallerPath, StringComparison.OrdinalIgnoreCase))
                    {
                        File.Copy(Application.ExecutablePath, uninstallerPath, true);
                    }
                }
                catch { }

                CreateShortcuts(exePath, appDir, _desktopShortcutCheck.Checked);
                RegisterUninstallEntry(baseDir, appDir, exePath, uninstallerPath, versionLabel);

                SetStatus("SnegmirOverlay " + versionLabel + " успешно установлен!", 100);
                _installBtn.Text = "Готово";

                if (_launchAfterCheck.Checked)
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = exePath,
                        WorkingDirectory = appDir,
                        UseShellExecute = true
                    });
                    Close();
                }
            }
            catch (Exception ex)
            {
                SetStatus("Ошибка: " + ex.Message, 0);
                MessageBox.Show(this, ex.Message, "Ошибка установки SnegmirOverlay", MessageBoxButtons.OK, MessageBoxIcon.Error);
                _installBtn.Enabled = true;
                _desktopShortcutCheck.Enabled = true;
                _launchAfterCheck.Enabled = true;
            }
            finally
            {
                _busy = false;
                try
                {
                    if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true);
                }
                catch { }
            }
        }

        private static ReleaseMeta FetchReleaseMeta()
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | (SecurityProtocolType)3072;
            var req = (HttpWebRequest)WebRequest.Create(Config.UpdateApiUrl);
            req.Method = "GET";
            req.Accept = "application/json";
            req.UserAgent = "SnegmirSetup/1.0";
            req.Timeout = 12000;

            using (var resp = (HttpWebResponse)req.GetResponse())
            using (var reader = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                string json = reader.ReadToEnd();
                var serializer = new JavaScriptSerializer();
                var dict = serializer.Deserialize<Dictionary<string, object>>(json);
                if (dict == null) throw new Exception("Пустой ответ от сервера обновлений.");

                string version = GetString(dict, "version");
                string sha = GetString(dict, "sha256").ToLowerInvariant();
                string repoUrl = GetString(dict, "repo_url");
                if (string.IsNullOrEmpty(repoUrl)) repoUrl = Config.DefaultRepoUrl;
                repoUrl = repoUrl.TrimEnd('/');

                if (string.IsNullOrEmpty(version))
                {
                    throw new Exception("На сервере пока не опубликован релиз SnegmirOverlay.");
                }

                long size = 0;
                if (dict.ContainsKey("size") && dict["size"] != null)
                {
                    long.TryParse(dict["size"].ToString(), out size);
                }

                string fileName = "SnegmirOverlay-" + version + "-win-x64.zip";
                string downloadUrl = repoUrl + "/releases/download/v" + version + "/" + fileName;

                if (string.IsNullOrEmpty(sha))
                {
                    sha = TryFetchShaFromSums(repoUrl + "/releases/download/v" + version + "/SHA256SUMS.txt", fileName);
                }

                return new ReleaseMeta
                {
                    Version = version,
                    Sha256 = sha,
                    Size = size,
                    RepoUrl = repoUrl,
                    DownloadUrl = downloadUrl,
                    Notes = GetString(dict, "notes")
                };
            }
        }

        private static string TryFetchShaFromSums(string sumsUrl, string fileName)
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(sumsUrl);
                req.Method = "GET";
                req.UserAgent = "SnegmirSetup/1.0";
                req.Timeout = 10000;
                using (var resp = (HttpWebResponse)req.GetResponse())
                using (var reader = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    string line;
                    while ((line = reader.ReadLine()) != null)
                    {
                        var m = Regex.Match(line.Trim(), @"^([0-9a-fA-F]{64})\s+\*?(.+)$");
                        if (m.Success && string.Equals(m.Groups[2].Value.Trim(), fileName, StringComparison.OrdinalIgnoreCase))
                        {
                            return m.Groups[1].Value.ToLowerInvariant();
                        }
                    }
                }
            }
            catch { }
            return "";
        }

        private static string GetString(Dictionary<string, object> dict, string key)
        {
            if (!dict.ContainsKey(key) || dict[key] == null) return "";
            return dict[key].ToString().Trim();
        }

        private async Task DownloadFileAsync(string url, string destPath, long expectedSize)
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | (SecurityProtocolType)3072;
            await Task.Run(() =>
            {
                var req = (HttpWebRequest)WebRequest.Create(url);
                req.Method = "GET";
                req.UserAgent = "SnegmirSetup/1.0";
                req.AllowAutoRedirect = true;
                req.Timeout = 30000;

                using (var resp = (HttpWebResponse)req.GetResponse())
                using (var input = resp.GetResponseStream())
                using (var output = File.Create(destPath))
                {
                    long total = resp.ContentLength > 0 ? resp.ContentLength : expectedSize;
                    byte[] buf = new byte[65536];
                    long received = 0;
                    int read;
                    while ((read = input.Read(buf, 0, buf.Length)) > 0)
                    {
                        output.Write(buf, 0, read);
                        received += read;
                        if (total > 0)
                        {
                            int pct = 10 + (int)Math.Min(65, (received * 65L) / total);
                            double mb = received / (1024.0 * 1024.0);
                            double totalMb = total / (1024.0 * 1024.0);
                            SetStatus(string.Format("Скачивание… {0:F1} / {1:F1} МБ", mb, totalMb), pct);
                        }
                    }
                }
            });
        }

        private static string ComputeSha256(string filePath)
        {
            using (var sha = SHA256.Create())
            using (var stream = File.OpenRead(filePath))
            {
                byte[] hash = sha.ComputeHash(stream);
                var sb = new StringBuilder(64);
                foreach (byte b in hash) sb.Append(b.ToString("x2"));
                return sb.ToString();
            }
        }

        private static void StopRunningOverlay()
        {
            foreach (var proc in Process.GetProcessesByName("SnegmirOverlay"))
            {
                try
                {
                    proc.CloseMainWindow();
                    if (!proc.WaitForExit(3000))
                    {
                        proc.Kill();
                        proc.WaitForExit(3000);
                    }
                }
                catch { }
            }
        }

        private static void ExtractPackage(string zipPath, string tempRoot, string appDir)
        {
            string extractDir = Path.Combine(tempRoot, "extracted");
            Directory.CreateDirectory(extractDir);
            ZipFile.ExtractToDirectory(zipPath, extractDir);

            string sourceDir = extractDir;
            string nested = Path.Combine(extractDir, Config.AppFolderName);
            if (Directory.Exists(nested) && File.Exists(Path.Combine(nested, Config.ExeName)))
            {
                sourceDir = nested;
            }

            CopyDirectory(sourceDir, appDir);
        }

        private static void CopyDirectory(string sourceDir, string targetDir)
        {
            Directory.CreateDirectory(targetDir);
            foreach (string file in Directory.GetFiles(sourceDir))
            {
                string dest = Path.Combine(targetDir, Path.GetFileName(file));
                File.Copy(file, dest, true);
            }
            foreach (string dir in Directory.GetDirectories(sourceDir))
            {
                string dest = Path.Combine(targetDir, Path.GetFileName(dir));
                CopyDirectory(dir, dest);
            }
        }

        private static void CreateShortcuts(string exePath, string workDir, bool desktop)
        {
            string startMenuDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                Config.AppFolderName
            );
            Directory.CreateDirectory(startMenuDir);
            CreateShortcut(Path.Combine(startMenuDir, "SnegmirOverlay.lnk"), exePath, workDir);

            if (desktop)
            {
                string desktopDir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                CreateShortcut(Path.Combine(desktopDir, "SnegmirOverlay.lnk"), exePath, workDir);
            }
        }

        private static void CreateShortcut(string lnkPath, string targetPath, string workDir)
        {
            try
            {
                Type shellType = Type.GetTypeFromProgID("WScript.Shell");
                if (shellType == null) return;
                object shell = Activator.CreateInstance(shellType);
                object shortcut = shellType.InvokeMember(
                    "CreateShortcut",
                    BindingFlags.InvokeMethod,
                    null,
                    shell,
                    new object[] { lnkPath }
                );
                Type scType = shortcut.GetType();
                scType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath });
                scType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workDir });
                scType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { "SnegmirOverlay — ИИ-помощник для Skyrim Requiem" });
                scType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath + ",0" });
                scType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
            }
            catch { }
        }

        private static void RegisterUninstallEntry(string baseDir, string appDir, string exePath, string uninstallerPath, string version)
        {
            try
            {
                using (var key = Registry.CurrentUser.CreateSubKey(Config.UninstallRegKey))
                {
                    if (key == null) return;
                    key.SetValue("DisplayName", "SnegmirOverlay");
                    key.SetValue("DisplayVersion", version);
                    key.SetValue("Publisher", "RequiemBase");
                    key.SetValue("InstallLocation", appDir);
                    key.SetValue("DisplayIcon", exePath);
                    key.SetValue("UninstallString", "\"" + uninstallerPath + "\" --uninstall");
                    key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                    key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                }
            }
            catch { }
        }

        public static void RunUninstall()
        {
            var res = MessageBox.Show(
                "Удалить SnegmirOverlay?\n\nПапка программы (app\\) и ярлыки будут удалены. Пользовательские данные (data\\) можно удалить вручную при необходимости.",
                "Удаление SnegmirOverlay",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Question
            );
            if (res != DialogResult.Yes) return;

            StopRunningOverlay();
            string baseDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                Config.AppFolderName
            );
            string appDir = Path.Combine(baseDir, "app");
            try { if (Directory.Exists(appDir)) Directory.Delete(appDir, true); } catch { }

            try
            {
                string desktopLnk = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "SnegmirOverlay.lnk");
                if (File.Exists(desktopLnk)) File.Delete(desktopLnk);
            }
            catch { }

            try
            {
                string startMenuDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Config.AppFolderName);
                if (Directory.Exists(startMenuDir)) Directory.Delete(startMenuDir, true);
            }
            catch { }

            try { Registry.CurrentUser.DeleteSubKeyTree(Config.UninstallRegKey, false); } catch { }

            MessageBox.Show("SnegmirOverlay удалён.", "Удаление завершено", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string localZip = null;
            string sha = null;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--uninstall")
                {
                    SetupForm.RunUninstall();
                    return;
                }
                if (args[i] == "--zip" && i + 1 < args.Length)
                {
                    localZip = args[++i];
                }
                else if (args[i] == "--sha256" && i + 1 < args.Length)
                {
                    sha = args[++i];
                }
            }

            Application.Run(new SetupForm(localZip, sha));
        }
    }
}
