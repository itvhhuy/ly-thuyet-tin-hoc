#Requires -Version 5.1
Add-Type -AssemblyName System.IO.Compression.FileSystem
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$appRoot   = Split-Path -Parent $scriptDir
$workspaceRoot = Split-Path -Parent $appRoot
$theoryRoot = Join-Path $workspaceRoot "ly-thuyet"
$outDir = Join-Path $appRoot "assets\data"

if (-not (Test-Path $outDir)) {
  New-Item -ItemType Directory -Path $outDir -Force | Out-Null
}

function Parse-DocxFile {
  param(
    [string]$FilePath,
    [string]$Prefix
  )

  $zip = [System.IO.Compression.ZipFile]::OpenRead($FilePath)
  try {
    $docEntry = $zip.GetEntry("word/document.xml")
    if ($null -eq $docEntry) {
      throw "Không tìm thấy word/document.xml trong file: $FilePath"
    }
    $reader = New-Object System.IO.StreamReader($docEntry.Open(), [System.Text.Encoding]::UTF8)
    [xml]$xml = $reader.ReadToEnd()
    $reader.Close()
  } finally {
    $zip.Dispose()
  }

  $ns = New-Object System.Xml.XmlNamespaceManager($xml.NameTable)
  $ns.AddNamespace("w", "http://schemas.openxmlformats.org/wordprocessingml/2006/main")
  $wNs = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"

  $paras = $xml.SelectNodes("//w:body/w:p", $ns)
  $inBody = $false
  $currentModuleCode = "CHUNG"
  $currentModuleTitle = "Kiến thức chung"
  $moduleOrder = @()
  $moduleMap = @{}
  $questions = @()
  $curQ = $null
  $globalIndex = 0
  $moduleQuestionCounter = 0

  foreach ($p in $paras) {
    $runs = $p.SelectNodes(".//w:r", $ns)
    $textParts = @()
    $isRed = $false
    foreach ($r in $runs) {
      $tNodes = $r.SelectNodes(".//w:t | .//w:tab | .//w:br", $ns)
      $rText = ""
      foreach ($tn in $tNodes) {
        if ($tn.LocalName -eq "t") { $rText += $tn.InnerText }
        elseif ($tn.LocalName -eq "tab") { $rText += "`t" }
        elseif ($tn.LocalName -eq "br") { $rText += "`n" }
      }
      $textParts += $rText

      $colorNode = $r.SelectSingleNode("w:rPr/w:color", $ns)
      $highlightNode = $r.SelectSingleNode("w:rPr/w:highlight", $ns)
      if ($null -ne $colorNode) {
        $cVal = $colorNode.GetAttribute("val", $wNs)
        if ($cVal -match "^(?i)(EE0000|FF0000|C00000|E00000|D00000|FF3300|CC0000)$" -and $rText.Trim().Length -gt 0) {
          $isRed = $true
        }
      }
      if ($null -ne $highlightNode -and $rText.Trim().Length -gt 0) {
        $hVal = $highlightNode.GetAttribute("val", $wNs)
        if ($hVal -and $hVal -ne "none") {
          $isRed = $true
        }
      }
    }

    $text = ($textParts -join "").Trim()
    if ($text.Length -eq 0) { continue }

    $numPr = $p.SelectSingleNode("w:pPr/w:numPr", $ns)
    $hasNum = ($null -ne $numPr)

    # Bỏ qua mục lục (có dấu tab kèm số trang ở cuối dòng)
    if ($text -eq "MỤC LỤC" -or ($text -match "^(?i)MODULE\s+" -and $text -match "`t\d+$")) {
      continue
    }

    # Nhận diện tiêu đề MODULE
    if ($text -match "^(?i)MODULE\s+([^:]+):\s*(.+)$") {
      $inBody = $true
      $currentModuleCode = $Matches[1].Trim().ToUpper()
      $currentModuleTitle = $Matches[2].Trim()
      $moduleQuestionCounter = 0
      if (-not $moduleMap.ContainsKey($currentModuleCode)) {
        $moduleMap[$currentModuleCode] = [ordered]@{
          code  = $currentModuleCode
          title = $currentModuleTitle
          count = 0
        }
        $moduleOrder += $currentModuleCode
      }
      continue
    }

    if (-not $inBody) { continue }

    # Nhận diện phương án A., B., C., D. (ưu tiên kiểm tra trước phòng trường hợp đoạn đáp án có numPr)
    if ($text -match "^([A-Da-d])[\.\)]\s*(.+)$" -and ($null -ne $curQ) -and (-not $hasNum -or $curQ.options.Count -lt 4)) {
      if ($text -match "^([A-Da-d])[\.\)]\s*(.+)$" -and (-not ($text -match "^\d+[\)\.]\s+"))) {
        $optText = ($Matches[2] -replace "\s+", " ").Trim()
        $idx = $curQ.options.Count
        $curQ.options += $optText
        if ($isRed) {
          $curQ.correctIndex = $idx
        }
        continue
      }
    }

    # Nhận diện câu hỏi mới
    if ($hasNum -or $text -match "^\d+[\)\.]\s+") {
      if ($null -ne $curQ) {
        $questions += $curQ
      }
      $globalIndex++
      $moduleQuestionCounter++
      if (-not $moduleMap.ContainsKey($currentModuleCode)) {
        $moduleMap[$currentModuleCode] = [ordered]@{
          code  = $currentModuleCode
          title = $currentModuleTitle
          count = 0
        }
        $moduleOrder += $currentModuleCode
      }
      $moduleMap[$currentModuleCode].count++

      $cleanQ = (($text -replace "^\d+[\)\.]\s+", "") -replace "\s+", " ").Trim()
      $curQ = [ordered]@{
        id           = "$Prefix-q$globalIndex"
        number       = $globalIndex
        moduleNumber = $moduleQuestionCounter
        moduleCode   = $currentModuleCode
        moduleTitle  = $currentModuleTitle
        question     = $cleanQ
        options      = @()
        correctIndex = -1
      }
    } elseif ($null -ne $curQ) {
      $cleanCont = ($text -replace "\s+", " ").Trim()
      if ($curQ.options.Count -eq 0) {
        $curQ.question = ($curQ.question + " " + $cleanCont).Trim()
      } else {
        $lastIdx = $curQ.options.Count - 1
        $curQ.options[$lastIdx] = ($curQ.options[$lastIdx] + " " + $cleanCont).Trim()
        if ($isRed) {
          $curQ.correctIndex = $lastIdx
        }
      }
    }
  }

  if ($null -ne $curQ) {
    $questions += $curQ
  }

  # Kiểm tra tính hợp lệ
  $warnings = @()
  foreach ($q in $questions) {
    if ($q.options.Count -lt 2) {
      $warnings += "Câu $($q.number) ($($q.moduleCode) câu $($q.moduleNumber)) chỉ có $($q.options.Count) đáp án."
    }
    if ($q.correctIndex -lt 0) {
      $warnings += "Câu $($q.number) ($($q.moduleCode) câu $($q.moduleNumber)) chưa đánh dấu đỏ đáp án đúng."
    }
  }

  $modulesList = @()
  foreach ($mCode in $moduleOrder) {
    $modulesList += $moduleMap[$mCode]
  }

  return [ordered]@{
    sourceFile    = (Split-Path -Leaf $FilePath)
    totalQuestions = $questions.Count
    modules       = $modulesList
    questions     = $questions
    warnings      = $warnings
  }
}

function Resolve-SetFiles {
  param([string]$FolderPath)
  $result = @{
    "de-1" = $null
    "de-2" = $null
  }
  if (-not (Test-Path $FolderPath)) { return $result }

  $files = @(Get-ChildItem -Path $FolderPath -Filter "*.docx" -File |
    Where-Object { -not $_.Name.StartsWith("~$") } |
    Sort-Object Name)

  $unassigned = @()
  foreach ($f in $files) {
    if ($f.BaseName -match "(?i)(version\s*2|ver\s*2|v2|de\s*2|đề\s*2|bo\s*de\s*2|bộ\s*đề\s*2)") {
      if ($null -eq $result["de-2"]) { $result["de-2"] = $f.FullName; continue }
    }
    if ($f.BaseName -match "(?i)(version\s*1|ver\s*1|v1|de\s*1|đề\s*1|bo\s*de\s*1|bộ\s*đề\s*1)") {
      if ($null -eq $result["de-1"]) { $result["de-1"] = $f.FullName; continue }
    }
    $unassigned += $f.FullName
  }

  foreach ($u in $unassigned) {
    if ($null -eq $result["de-1"]) { $result["de-1"] = $u }
    elseif ($null -eq $result["de-2"]) { $result["de-2"] = $u }
  }

  return $result
}

function Build-SetData {
  param(
    [string]$ProgramId,
    [string]$SetId,
    [string]$SetName,
    [string]$FilePath
  )

  if ([string]::IsNullOrEmpty($FilePath) -or -not (Test-Path $FilePath)) {
    return [ordered]@{
      id             = $SetId
      name           = $SetName
      available      = $false
      sourceFile     = $null
      examCount      = 30
      durationMinutes = 30
      totalQuestions = 0
      modules        = @()
      questions      = @()
    }
  }

  Write-Host "Đang đọc: $FilePath ..." -ForegroundColor Cyan
  $parsed = Parse-DocxFile -FilePath $FilePath -Prefix "$ProgramId-$SetId"

  if ($parsed.warnings.Count -gt 0) {
    foreach ($w in $parsed.warnings) {
      Write-Host "  [CẢNH BÁO] $w" -ForegroundColor Yellow
    }
  } else {
    Write-Host "  -> Thành công: $($parsed.totalQuestions) câu hỏi / $($parsed.modules.Count) module." -ForegroundColor Green
  }

  return [ordered]@{
    id              = $SetId
    name            = $SetName
    available       = ($parsed.totalQuestions -gt 0)
    sourceFile      = $parsed.sourceFile
    examCount       = 30
    durationMinutes = 30
    totalQuestions  = $parsed.totalQuestions
    modules         = $parsed.modules
    questions       = $parsed.questions
  }
}

$cbFiles = Resolve-SetFiles -FolderPath (Join-Path $theoryRoot "co-ban")
$ncFiles = Resolve-SetFiles -FolderPath (Join-Path $theoryRoot "nang-cao")

$bank = [ordered]@{
  generatedAt = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ssK")
  examConfig  = [ordered]@{
    questionsPerExam = 30
    durationMinutes  = 30
    maxScore         = 10
    passScore        = 5
  }
  programs = [ordered]@{
    "co-ban" = [ordered]@{
      id          = "co-ban"
      code        = "CNTT-CB"
      name        = "Tin học Cơ bản"
      fullName    = "Chuẩn kỹ năng sử dụng CNTT Cơ bản"
      description = "Ngân hàng câu hỏi trắc nghiệm gồm 6 Module (IU01 – IU06). Mỗi lượt thi lấy ngẫu nhiên 30 câu (5 câu / Module) trong 30 phút."
      badge       = "IU01 – IU06"
      sets        = [ordered]@{
        "de-1" = (Build-SetData -ProgramId "cb" -SetId "de-1" -SetName "Bộ đề số 1" -FilePath $cbFiles["de-1"])
        "de-2" = (Build-SetData -ProgramId "cb" -SetId "de-2" -SetName "Bộ đề số 2" -FilePath $cbFiles["de-2"])
      }
    }
    "nang-cao" = [ordered]@{
      id          = "nang-cao"
      code        = "CNTT-NC"
      name        = "Tin học Nâng cao"
      fullName    = "Chuẩn kỹ năng sử dụng CNTT Nâng cao"
      description = "Ngân hàng câu hỏi trắc nghiệm gồm 3 Module chuyên sâu (IU07 – IU09). Mỗi lượt thi lấy ngẫu nhiên 30 câu (10 câu / Module) trong 30 phút."
      badge       = "IU07 – IU09"
      sets        = [ordered]@{
        "de-1" = (Build-SetData -ProgramId "nc" -SetId "de-1" -SetName "Bộ đề số 1" -FilePath $ncFiles["de-1"])
        "de-2" = (Build-SetData -ProgramId "nc" -SetId "de-2" -SetName "Bộ đề số 2" -FilePath $ncFiles["de-2"])
      }
    }
  }
}

$json = $bank | ConvertTo-Json -Depth 12
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$jsonPath = Join-Path $outDir "question-bank.json"
$jsPath   = Join-Path $outDir "question-bank.js"

[System.IO.File]::WriteAllText($jsonPath, $json, $utf8NoBom)
$jsContent = "/* Tự động sinh bởi scripts/build-questions.ps1 - Không cần sửa thủ công */`nwindow.QUESTION_BANK = $json;`n"
[System.IO.File]::WriteAllText($jsPath, $jsContent, $utf8NoBom)

Write-Host "`nĐã xuất dữ liệu ngân hàng câu hỏi thành công:" -ForegroundColor Green
Write-Host "  - $jsonPath"
Write-Host "  - $jsPath"
