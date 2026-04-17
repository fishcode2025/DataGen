import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ExcelJS from 'exceljs';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const testDataDirectory = path.resolve(currentDirectory, '../test-data');

const fixtures = [
  {
    fileName: '来源去重测试.xlsx',
    sheets: [
      {
        name: '基础资料',
        rows: [
          ['姓名', '年龄', '身份证', '手机', '地址', '出生年月日', '车牌'],
          ['张三', 32, '310101199201011234', '13800000001', '上海市浦东新区', '1992-01-01', '沪A12345'],
          ['李四', 28, '330101199601013456', '13800000002', '杭州市西湖区', '1996-01-01', '浙A56789'],
        ],
      },
      {
        name: '出行轨迹',
        rows: [
          ['姓名', '出入机场', '时间', '港口'],
          ['张三', '虹桥机场', '2026-03-01 08:30:00', 'T2'],
          ['李四', '萧山机场', '2026-03-02 14:20:00', 'T3'],
        ],
      },
    ],
  },
  {
    fileName: '表定义去重测试.xlsx',
    sheets: [
      {
        name: '人员镜像',
        rows: [
          ['姓名', '年龄', '身份证', '手机', '地址', '出生年月日', '车牌'],
          ['王五', 35, '110101198901011111', '13800000003', '北京市朝阳区', '1989-01-01', '京A88888'],
        ],
      },
      {
        name: '设备清单',
        rows: [
          ['设备编号', '设备类型', '启用时间'],
          ['DEV-001', '手机', '2026-03-03 10:00:00'],
          ['DEV-002', '平板', '2026-03-03 11:00:00'],
        ],
      },
    ],
  },
  {
    fileName: '批次内重复表定义测试.xlsx',
    sheets: [
      {
        name: '人员基础A',
        rows: [
          ['姓名', '手机号', '城市'],
          ['张三', '13800000001', '上海'],
        ],
      },
      {
        name: '人员基础B',
        rows: [
          ['姓名', '手机号', '城市'],
          ['李四', '13800000002', '杭州'],
        ],
      },
      {
        name: '交易流水',
        rows: [
          ['订单号', '金额'],
          ['A001', 120],
        ],
      },
    ],
  },
  {
    fileName: '空白Sheet过滤测试.xlsx',
    sheets: [
      {
        name: '有效数据',
        rows: [
          ['姓名', '手机号', '城市'],
          ['张三', '13800000001', '上海'],
          ['  ', '   ', '   '],
          ['李四', '13800000002', '杭州'],
        ],
      },
      {
        name: '空白Sheet',
        rows: [],
      },
      {
        name: '只有空白行',
        rows: [['   ', '   ']],
      },
    ],
  },
  {
    fileName: '无有效Sheet测试.xlsx',
    sheets: [
      {
        name: '空白1',
        rows: [],
      },
      {
        name: '空白2',
        rows: [['   ', '   ', '   ']],
      },
    ],
  },
];

for (const fixture of fixtures) {
  const workbook = new ExcelJS.Workbook();

  for (const sheet of fixture.sheets) {
    const worksheet = workbook.addWorksheet(sheet.name);

    for (const row of sheet.rows) {
      worksheet.addRow(row);
    }
  }

  await workbook.xlsx.writeFile(path.join(testDataDirectory, fixture.fileName));
  console.log(`已生成 ${fixture.fileName}`);
}