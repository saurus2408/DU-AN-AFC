// Google Sheets API v4 Client dùng Web Crypto API (không phụ thuộc npm nặng)

export interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToPkcs8Bytes(pem: string): ArrayBuffer {
  const cleaned = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function getGoogleAccessToken(creds: ServiceAccountCredentials): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    })
  );

  const signingInput = `${header}.${claimSet}`;
  const keyData = pemToPkcs8Bytes(creds.private_key);
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyData,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );

  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Google OAuth error: ${tokenRes.status} ${errText}`);
  }

  const tokenData = await tokenRes.json();
  return tokenData.access_token as string;
}

export const SHEET_NAMES = {
  ORDERS: 'ĐƠN ĐĂNG KÝ',
  CUSTOMERS: 'DANH SÁCH KHÁCH HÀNG',
  EVENTS: 'LỊCH SỬ SỰ KIỆN',
  CHECKINS: 'LỊCH SỬ CHECK-IN',
  REVENUE: 'THỐNG KÊ DOANH THU',
} as const;

export const SHEET_HEADERS: Record<string, string[]> = {
  [SHEET_NAMES.ORDERS]: [
    'STT',
    'Mã đơn hàng',
    'Ngày đăng ký',
    'Giờ đăng ký',
    'Tên sự kiện',
    'Tên trận đấu',
    'Ngày tổ chức',
    'Địa điểm',
    'Họ và tên',
    'Số điện thoại',
    'Số lượng vé đăng ký',
    'Đơn giá vé',
    'Tổng tiền',
    'Nội dung chuyển khoản',
    'Đường dẫn ảnh chuyển khoản tạm thời',
    'Trạng thái đối soát',
    'Mã vé điện tử',
    'Số vé đã check-in',
    'Số vé còn lại',
    'Trạng thái check-in',
    'Thời gian check-in gần nhất',
    'Nhân viên check-in gần nhất',
    'Ghi chú',
  ],
  [SHEET_NAMES.CUSTOMERS]: [
    'Mã khách hàng',
    'Họ và tên',
    'Số điện thoại',
    'Ngày đăng ký lần đầu',
    'Ngày đăng ký gần nhất',
    'Tổng số buổi đã đăng ký',
    'Tổng số buổi thực tế tham gia',
    'Tổng số vé đã mua',
    'Tổng số tiền đăng ký',
    'Tổng số tiền đã đối soát',
    'Ghi chú',
  ],
  [SHEET_NAMES.EVENTS]: [
    'Tên sự kiện',
    'Tên trận đấu',
    'Ngày tổ chức',
    'Trạng thái',
    'Tổng vé mở bán',
    'Vé đăng ký hợp lệ',
    'Vé đã hủy',
    'Vé đã check-in',
    'Vé chưa check-in',
    'Doanh thu đăng ký (VNĐ)',
    'Thực thu đối soát (VNĐ)',
  ],
  [SHEET_NAMES.CHECKINS]: [
    'Thời gian quét',
    'Mã đơn hàng',
    'Mã khách hàng',
    'Họ và tên',
    'Tên sự kiện',
    'Địa điểm',
    'Nhân viên thực hiện',
    'Đã check-in',
    'Tổng vé đơn',
    'Vé còn lại',
  ],
  [SHEET_NAMES.REVENUE]: [
    'Tên sự kiện',
    'Địa điểm',
    'Số đơn hợp lệ',
    'Tổng vé bán',
    'Doanh thu đăng ký (VNĐ)',
    'Thực thu đã nhận (VNĐ)',
    'Cần kiểm tra (VNĐ)',
    'Giá trị đơn đã hủy (VNĐ)',
  ],
};

async function sheetsFetch(url: string, accessToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Sheets API ${res.status}: ${errText}`);
  }
  return res.json();
}

export async function ensureSheetsInitialized(spreadsheetId: string, accessToken: string) {
  const meta = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
    accessToken
  );

  const existingTitles = new Set<string>(
    (meta.sheets || []).map((s: { properties: { title: string } }) => s.properties.title)
  );

  const missingTitles = Object.values(SHEET_NAMES).filter((t) => !existingTitles.has(t));
  if (missingTitles.length > 0) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingTitles.map((title) => ({
            addSheet: { properties: { title } },
          })),
        }),
      }
    );

    // Ghi header cho các sheet vừa tạo
    for (const title of missingTitles) {
      const headers = SHEET_HEADERS[title];
      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          `'${title}'!A1`
        )}?valueInputOption=USER_ENTERED`,
        accessToken,
        {
          method: 'PUT',
          body: JSON.stringify({ values: [headers] }),
        }
      );
    }
  }
}

export async function findOrderRowIndex(
  spreadsheetId: string,
  accessToken: string,
  orderCode: string
): Promise<{ rowIndex: number | null; totalRows: number }> {
  const range = encodeURIComponent(`'${SHEET_NAMES.ORDERS}'!B:B`);
  const data = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
    accessToken
  );
  const values: string[][] = data.values || [];
  for (let i = 1; i < values.length; i++) {
    if (values[i][0] === orderCode) {
      return { rowIndex: i + 1, totalRows: values.length };
    }
  }
  return { rowIndex: null, totalRows: values.length };
}

export async function upsertOrderRow(
  spreadsheetId: string,
  accessToken: string,
  rowValues: (string | number)[],
  orderCode: string,
  knownRowIndex?: number | null
): Promise<number> {
  let targetRow = knownRowIndex ?? null;
  let totalRows = 1;

  if (!targetRow) {
    const found = await findOrderRowIndex(spreadsheetId, accessToken, orderCode);
    targetRow = found.rowIndex;
    totalRows = found.totalRows;
  }

  if (targetRow) {
    rowValues[0] = targetRow - 1; // STT giữ đúng theo dòng
    const range = encodeURIComponent(`'${SHEET_NAMES.ORDERS}'!A${targetRow}:W${targetRow}`);
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}?valueInputOption=USER_ENTERED`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [rowValues] }),
      }
    );
    return targetRow;
  } else {
    rowValues[0] = Math.max(1, totalRows); // STT mới
    const range = encodeURIComponent(`'${SHEET_NAMES.ORDERS}'!A1:W1`);
    const appended = await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ values: [rowValues] }),
      }
    );
    const updatedRange: string = appended.updates?.updatedRange || '';
    const match = updatedRange.match(/!A(\d+):/);
    return match ? parseInt(match[1], 10) : totalRows + 1;
  }
}

export async function appendSheetRow(
  spreadsheetId: string,
  accessToken: string,
  sheetTitle: string,
  rowValues: (string | number)[]
) {
  const range = encodeURIComponent(`'${sheetTitle}'!A1`);
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ values: [rowValues] }),
    }
  );
}

export async function replaceSheetContent(
  spreadsheetId: string,
  accessToken: string,
  sheetTitle: string,
  rows: (string | number)[][]
) {
  const clearRange = encodeURIComponent(`'${sheetTitle}'!A2:Z10000`);
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${clearRange}:clear`,
    accessToken,
    { method: 'POST' }
  );
  if (rows.length > 0) {
    const putRange = encodeURIComponent(`'${sheetTitle}'!A2`);
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${putRange}?valueInputOption=USER_ENTERED`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: rows }),
      }
    );
  }
}
