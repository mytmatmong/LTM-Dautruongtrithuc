param (
    [int[]]$Stages = @(2, 10, 25, 50, 100),
    [string]$ServerHost = "127.0.0.1",
    [int]$ServerPort = 8080
)

& python (Join-Path $PSScriptRoot 'stress_test.py') --host $ServerHost --port $ServerPort @Stages
exit $LASTEXITCODE
