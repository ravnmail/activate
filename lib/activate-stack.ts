import * as path from 'node:path'
import * as cdk from 'aws-cdk-lib'
import * as certificatemanager from 'aws-cdk-lib/aws-certificatemanager'
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront'
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins'
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs'
import * as logs from 'aws-cdk-lib/aws-logs'
import * as ssm from 'aws-cdk-lib/aws-ssm'
import * as wafv2 from 'aws-cdk-lib/aws-wafv2'
import type { Construct } from 'constructs'

export interface ActivateStackProps extends cdk.StackProps {
  certificateArn: string
  domainName: string
  enableWaf?: boolean
}

export class ActivateStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: ActivateStackProps) {
    super(scope, id, props)

    // DynamoDB Table for License Data
    const licenseTable = new dynamodb.Table(this, 'LicenseTable', {
      tableName: 'ravn-licenses',
      partitionKey: { name: 'licenseKey', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      pointInTimeRecovery: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      stream: dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
    })

    // Add GSI for instanceId lookups
    licenseTable.addGlobalSecondaryIndex({
      indexName: 'instanceId-index',
      partitionKey: { name: 'instanceId', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    })

    // Add GSI for email lookups (for trial tracking)
    licenseTable.addGlobalSecondaryIndex({
      indexName: 'email-index',
      partitionKey: { name: 'user_email', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    })

    // SSM Parameters for API Keys (to be manually set after deployment)
    const lemonsqueezyApiKeyParam = ssm.StringParameter.fromSecureStringParameterAttributes(
      this,
      'LemonsqueezyApiKey',
      {
        parameterName: '/ravn/activate/lemonsqueezy-api-key',
      }
    )

    const openrouterApiKeyParam = ssm.StringParameter.fromSecureStringParameterAttributes(this, 'OpenrouterApiKey', {
      parameterName: '/ravn/activate/openrouter-api-key',
    })

    const webhookSecretParam = ssm.StringParameter.fromSecureStringParameterAttributes(this, 'WebhookSecret', {
      parameterName: '/ravn/activate/webhook-secret',
    })

    // Common Lambda environment variables
    const commonEnv = {
      TABLE_NAME: licenseTable.tableName,
      LEMONSQUEEZY_API_KEY_PARAM: lemonsqueezyApiKeyParam.parameterName,
      OPENROUTER_API_KEY_PARAM: openrouterApiKeyParam.parameterName,
      WEBHOOK_SECRET_PARAM: webhookSecretParam.parameterName,
      NODE_OPTIONS: '--enable-source-maps',
    }

    // Common Lambda props
    const commonLambdaProps = {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      timeout: cdk.Duration.seconds(30),
      memorySize: 512,
      environment: commonEnv,
      logRetention: logs.RetentionDays.ONE_MONTH,
      tracing: lambda.Tracing.ACTIVE,
    }

    // Trial Lambda
    const trialFunction = new nodejs.NodejsFunction(this, 'TrialFunction', {
      ...commonLambdaProps,
      entry: path.join(__dirname, '../lambda/handlers/trial.ts'),
      handler: 'handler',
      functionName: 'ravn-trial',
      description: 'Creates trial licenses and API keys',
    })

    // Activate Lambda
    const activateFunction = new nodejs.NodejsFunction(this, 'ActivateFunction', {
      ...commonLambdaProps,
      entry: path.join(__dirname, '../lambda/handlers/activate.ts'),
      handler: 'handler',
      functionName: 'ravn-activate',
      description: 'Activates RAVN licenses and creates API keys',
    })

    // Validate Lambda
    const validateFunction = new nodejs.NodejsFunction(this, 'ValidateFunction', {
      ...commonLambdaProps,
      entry: path.join(__dirname, '../lambda/handlers/validate.ts'),
      handler: 'handler',
      functionName: 'ravn-validate',
      description: 'Validates RAVN licenses and refreshes API keys',
    })

    // Webhook Lambda
    const webhookFunction = new nodejs.NodejsFunction(this, 'WebhookFunction', {
      ...commonLambdaProps,
      entry: path.join(__dirname, '../lambda/handlers/webhook.ts'),
      handler: 'handler',
      functionName: 'ravn-webhook',
      description: 'Handles LemonSqueezy webhooks',
    })

    // Grant permissions
    licenseTable.grantReadWriteData(trialFunction)
    licenseTable.grantReadWriteData(activateFunction)
    licenseTable.grantReadWriteData(validateFunction)
    licenseTable.grantReadWriteData(webhookFunction)

    lemonsqueezyApiKeyParam.grantRead(trialFunction)
    lemonsqueezyApiKeyParam.grantRead(activateFunction)
    lemonsqueezyApiKeyParam.grantRead(validateFunction)
    lemonsqueezyApiKeyParam.grantRead(webhookFunction)

    openrouterApiKeyParam.grantRead(trialFunction)
    openrouterApiKeyParam.grantRead(activateFunction)
    openrouterApiKeyParam.grantRead(validateFunction)
    openrouterApiKeyParam.grantRead(webhookFunction)

    webhookSecretParam.grantRead(webhookFunction)

    // Create Function URLs for each Lambda
    const trialFunctionUrl = trialFunction.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
      cors: {
        allowedOrigins: ['*'],
        allowedMethods: [lambda.HttpMethod.POST],
        allowedHeaders: ['Content-Type', 'X-Api-Key'],
      },
    })

    const activateFunctionUrl = activateFunction.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
      cors: {
        allowedOrigins: ['*'],
        allowedMethods: [lambda.HttpMethod.POST],
        allowedHeaders: ['Content-Type', 'X-Api-Key'],
      },
    })

    const validateFunctionUrl = validateFunction.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
      cors: {
        allowedOrigins: ['*'],
        allowedMethods: [lambda.HttpMethod.POST],
        allowedHeaders: ['Content-Type', 'X-Api-Key'],
      },
    })

    const webhookFunctionUrl = webhookFunction.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
      cors: {
        allowedOrigins: ['*'],
        allowedMethods: [lambda.HttpMethod.POST],
        allowedHeaders: ['Content-Type', 'X-Signature'],
      },
    })

    // Import existing certificate (must be in us-east-1 for CloudFront)
    const certificate = certificatemanager.Certificate.fromCertificateArn(this, 'Certificate', props.certificateArn)

    // CloudFront Distribution
    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      comment: 'RAVN Mail Activation Service',
      domainNames: [props.domainName],
      certificate,
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      defaultBehavior: {
        origin: new origins.HttpOrigin(cdk.Fn.select(2, cdk.Fn.split('/', activateFunctionUrl.url)), {
          protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
        }),
        allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
      },
      additionalBehaviors: {
        '/v1/trial': {
          origin: new origins.HttpOrigin(cdk.Fn.select(2, cdk.Fn.split('/', trialFunctionUrl.url)), {
            protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
          }),
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
        '/v1/validate': {
          origin: new origins.HttpOrigin(cdk.Fn.select(2, cdk.Fn.split('/', validateFunctionUrl.url)), {
            protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
          }),
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
        '/v1/webhook': {
          origin: new origins.HttpOrigin(cdk.Fn.select(2, cdk.Fn.split('/', webhookFunctionUrl.url)), {
            protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
          }),
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
    })

    // Optional WAF
    if (props.enableWaf) {
      const webAcl = new wafv2.CfnWebACL(this, 'WebACL', {
        scope: 'CLOUDFRONT',
        defaultAction: { allow: {} },
        visibilityConfig: {
          cloudWatchMetricsEnabled: true,
          metricName: 'RavnActivateWebACL',
          sampledRequestsEnabled: true,
        },
        rules: [
          {
            name: 'RateLimitRule',
            priority: 1,
            statement: {
              rateBasedStatement: {
                limit: 100,
                aggregateKeyType: 'IP',
              },
            },
            action: { block: {} },
            visibilityConfig: {
              cloudWatchMetricsEnabled: true,
              metricName: 'RateLimitRule',
              sampledRequestsEnabled: true,
            },
          },
          {
            name: 'AWSManagedRulesCommonRuleSet',
            priority: 2,
            statement: {
              managedRuleGroupStatement: {
                vendorName: 'AWS',
                name: 'AWSManagedRulesCommonRuleSet',
              },
            },
            overrideAction: { none: {} },
            visibilityConfig: {
              cloudWatchMetricsEnabled: true,
              metricName: 'AWSManagedRulesCommonRuleSet',
              sampledRequestsEnabled: true,
            },
          },
        ],
      })

      // Construct CloudFront distribution ARN manually
      const distributionArn = cdk.Stack.of(this).formatArn({
        service: 'cloudfront',
        region: '',
        resource: 'distribution',
        resourceName: distribution.distributionId,
        arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
      })

      new wafv2.CfnWebACLAssociation(this, 'WebACLAssociation', {
        resourceArn: distributionArn,
        webAclArn: webAcl.attrArn,
      })
    }

    // Outputs
    new cdk.CfnOutput(this, 'DistributionDomainName', {
      value: distribution.distributionDomainName,
      description: 'CloudFront distribution domain name',
    })

    new cdk.CfnOutput(this, 'DistributionId', {
      value: distribution.distributionId,
      description: 'CloudFront distribution ID',
    })

    new cdk.CfnOutput(this, 'ActivateFunctionUrl', {
      value: activateFunctionUrl.url,
      description: 'Activate function URL (direct access for testing)',
    })

    new cdk.CfnOutput(this, 'TrialFunctionUrl', {
      value: trialFunctionUrl.url,
      description: 'Trial function URL (direct access for testing)',
    })

    new cdk.CfnOutput(this, 'ValidateFunctionUrl', {
      value: validateFunctionUrl.url,
      description: 'Validate function URL (direct access for testing)',
    })

    new cdk.CfnOutput(this, 'WebhookFunctionUrl', {
      value: webhookFunctionUrl.url,
      description: 'Webhook function URL (configure this in LemonSqueezy)',
    })

    new cdk.CfnOutput(this, 'TableName', {
      value: licenseTable.tableName,
      description: 'DynamoDB table name',
    })

    new cdk.CfnOutput(this, 'PostDeploymentInstructions', {
      value: [
        'After deployment, set these SSM parameters:',
        `aws ssm put-parameter --name ${lemonsqueezyApiKeyParam.parameterName} --value "YOUR_LEMONSQUEEZY_API_KEY" --overwrite`,
        `aws ssm put-parameter --name ${openrouterApiKeyParam.parameterName} --value "YOUR_OPENROUTER_API_KEY" --overwrite`,
        `aws ssm put-parameter --name ${webhookSecretParam.parameterName} --value "YOUR_WEBHOOK_SECRET" --overwrite`,
      ].join('\n'),
      description: 'Post-deployment setup instructions',
    })
  }
}
