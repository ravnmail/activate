import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { LicenseData } from './types';

const client = new DynamoDBClient({ region: process.env.AWS_REGION || 'eu-west-1' });
const docClient = DynamoDBDocumentClient.from(client);

const TABLE_NAME = process.env.TABLE_NAME!;

export async function getLicenseByKey(licenseKey: string): Promise<LicenseData | null> {
  const result = await docClient.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { licenseKey },
    })
  );

  return result.Item as LicenseData || null;
}

export async function getLicenseByInstanceId(instanceId: string): Promise<LicenseData | null> {
  const result = await docClient.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: 'instanceId-index',
      KeyConditionExpression: 'instanceId = :instanceId',
      ExpressionAttributeValues: {
        ':instanceId': instanceId,
      },
      Limit: 1,
    })
  );

  return result.Items?.[0] as LicenseData || null;
}

export async function getLicensesByEmail(email: string): Promise<LicenseData[]> {
  const result = await docClient.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: 'email-index',
      KeyConditionExpression: 'user_email = :email',
      ExpressionAttributeValues: {
        ':email': email,
      },
    })
  );

  return (result.Items as LicenseData[]) || [];
}

export async function saveLicense(license: LicenseData): Promise<void> {
  await docClient.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: license,
    })
  );
}

export async function updateLicenseStatus(
  licenseKey: string,
  status: 'active' | 'inactive' | 'trial',
  aiDetails?: LicenseData['ai_details']
): Promise<void> {
  const updateExpression = aiDetails
    ? 'SET #status = :status, ai_details = :aiDetails'
    : 'SET #status = :status';

  const expressionAttributeValues: any = {
    ':status': status,
  };

  if (aiDetails) {
    expressionAttributeValues[':aiDetails'] = aiDetails;
  }

  await docClient.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { licenseKey },
      UpdateExpression: updateExpression,
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: expressionAttributeValues,
    })
  );
}

export async function disableApiKey(licenseKey: string): Promise<void> {
  await docClient.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { licenseKey },
      UpdateExpression: 'SET #status = :status, ai_details = :aiDetails',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':status': 'inactive',
        ':aiDetails': null,
      },
    })
  );
}
