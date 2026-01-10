#!/usr/bin/env node
import 'source-map-support/register'
import * as cdk from 'aws-cdk-lib'
import { ActivateStack } from '../lib/activate-stack'

const app = new cdk.App()

const certificateArn = app.node.tryGetContext('certificateArn') || process.env.CERTIFICATE_ARN
if (!certificateArn) {
  throw new Error(
    'Certificate ARN must be provided via context (--context certificateArn=arn:...) or CERTIFICATE_ARN environment variable'
  )
}

const domainName = app.node.tryGetContext('domainName') || process.env.DOMAIN_NAME
if (!domainName) {
  throw new Error(
    'Domain name must be provided via context (--context domainName=example.com) or DOMAIN_NAME environment variable'
  )
}
const enableWaf = app.node.tryGetContext('enableWaf') === 'true' || process.env.ENABLE_WAF === 'true'

new ActivateStack(app, 'RavnActivateStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: 'eu-west-1',
  },
  certificateArn,
  enableWaf,
  domainName,
})
