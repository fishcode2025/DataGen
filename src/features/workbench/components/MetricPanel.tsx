import { Card, Col, Row, Statistic, Typography } from 'antd';

interface MetricItem {
  label: string;
  value: string;
  caption: string;
}

interface MetricPanelProps {
  items: MetricItem[];
}

export const MetricPanel = ({ items }: MetricPanelProps) => {
  return (
    <Row gutter={[16, 16]}>
      {items.map((item) => (
        <Col key={item.label} span={6}>
          <Card className="glass-card metric-card" variant="borderless">
            <Statistic title={item.label} value={item.value} />
            <Typography.Paragraph className="muted-copy" style={{ marginBottom: 0 }}>
              {item.caption}
            </Typography.Paragraph>
          </Card>
        </Col>
      ))}
    </Row>
  );
};
