package model

import (
	"testing"
	"time"
)

func TestCalendarPeriods(t *testing.T) {
	for _, tt := range []struct{ at, p, a, b string }{
		{"2026-12-31T16:00:00Z", "day", "2027-01-01", "2027-01-02"},
		{"2027-01-03T10:00:00+08:00", "week", "2026-12-28", "2027-01-04"},
		{"2027-01-04T10:00:00+08:00", "week", "2027-01-04", "2027-01-11"},
		{"2024-02-29T10:00:00+08:00", "month", "2024-02-01", "2024-03-01"},
		{"2026-12-31T16:00:00Z", "year", "2027-01-01", "2028-01-01"},
	} {
		t.Run(tt.p+tt.at, func(t *testing.T) {
			at, _ := time.Parse(time.RFC3339, tt.at)
			a, b, e := Period(tt.p, at)
			if e != nil || a != tt.a || b != tt.b {
				t.Fatalf("%s %s %v", a, b, e)
			}
		})
	}
	if _, _, e := Period("invalid", time.Now()); e == nil {
		t.Fatal("应拒绝无效周期")
	}
}
func TestLegacyAndValidation(t *testing.T) {
	d, e := Decode([]byte(`{"version":1,"settings":{"goal":2000,"interval":60,"enabled":true,"placement":"center","start":"08:00","end":"22:00","stopAtGoal":true,"autoStart":true},"goals":{"2020-01-01":2000},"records":[{"id":"legacy-1","amount":450,"day":"2020-01-01","at":"2020-01-01T10:00:00+08:00"}]}`))
	if e != nil || d.Revision != 0 {
		t.Fatal(e)
	}
	if d.Settings.CloseAction != "tray" || len(d.Settings.QuickAmounts) != 2 || d.Settings.QuickAmounts[0] != 450 {
		t.Fatal("旧设置默认值错误")
	}
	d.Records = append(d.Records, d.Records[0])
	if Validate(d) == nil {
		t.Fatal("应拒绝重复 ID")
	}
}
