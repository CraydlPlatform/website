# -----------------------------------------------------------------------------
# Lead-form uploads to Google Drive (craydl.com/book-now)
#
# A small Node Lambda with a public Function URL hands out Google Drive resumable
# upload sessions; the browser then uploads files straight to Drive. Code lives in
# workers/lead-uploads/. Google OAuth credentials are NOT managed here: they are
# SecureString parameters under /craydl/lead-uploads/ (see the code's header).
# Until they exist the function reports { enabled: false } and the form shows the
# "paste a link" field instead of the upload box.
# -----------------------------------------------------------------------------

data "archive_file" "lead_uploads" {
  type        = "zip"
  source_file = "${path.module}/../workers/lead-uploads/index.js"
  output_path = "${path.module}/.build/lead-uploads.zip"
}

resource "aws_iam_role" "lead_uploads" {
  name = "${local.project}-lead-uploads"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "lead_uploads_logs" {
  role       = aws_iam_role.lead_uploads.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

data "aws_caller_identity" "current" {}

resource "aws_iam_role_policy" "lead_uploads_ssm" {
  name = "read-lead-upload-secrets"
  role = aws_iam_role.lead_uploads.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ReadParams"
        Effect   = "Allow"
        Action   = ["ssm:GetParametersByPath", "ssm:GetParameters", "ssm:GetParameter"]
        Resource = "arn:aws:ssm:${var.aws_region}:${data.aws_caller_identity.current.account_id}:parameter/craydl/lead-uploads*"
      },
      {
        Sid       = "DecryptViaSsm"
        Effect    = "Allow"
        Action    = ["kms:Decrypt"]
        Resource  = "*"
        Condition = { StringEquals = { "kms:ViaService" = "ssm.${var.aws_region}.amazonaws.com" } }
      }
    ]
  })
}

resource "aws_cloudwatch_log_group" "lead_uploads" {
  name              = "/aws/lambda/${local.project}-lead-uploads"
  retention_in_days = 30
}

resource "aws_lambda_function" "lead_uploads" {
  function_name    = "${local.project}-lead-uploads"
  role             = aws_iam_role.lead_uploads.arn
  runtime          = "nodejs20.x"
  handler          = "index.handler"
  filename         = data.archive_file.lead_uploads.output_path
  source_code_hash = data.archive_file.lead_uploads.output_base64sha256
  memory_size      = 256
  timeout          = 20

  environment {
    variables = {
      SSM_PATH = "/craydl/lead-uploads/"
    }
  }

  depends_on = [aws_cloudwatch_log_group.lead_uploads, aws_iam_role_policy_attachment.lead_uploads_logs]
}

resource "aws_lambda_function_url" "lead_uploads" {
  function_name      = aws_lambda_function.lead_uploads.function_name
  authorization_type = "NONE"

  cors {
    allow_origins = ["https://www.craydl.com", "https://craydl.com", "http://localhost:8765", "http://127.0.0.1:8765"]
    allow_methods = ["GET", "POST"]
    allow_headers = ["content-type"]
    max_age       = 3600
  }
}

output "lead_uploads_url" {
  description = "Set this as window.CRAYDL_UPLOAD_API in intake/form.html"
  value       = aws_lambda_function_url.lead_uploads.function_url
}
