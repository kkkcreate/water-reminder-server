package model

import (
	"encoding/json"
	"errors"
	"regexp"
	"time"
)

type Settings struct {
	Goal         int    `json:"goal"`
	Interval     int    `json:"interval"`
	Enabled      bool   `json:"enabled"`
	Placement    string `json:"placement"`
	Start        string `json:"start"`
	End          string `json:"end"`
	StopAtGoal   bool   `json:"stopAtGoal"`
	AutoStart    bool   `json:"autoStart"`
	CloseAction  string `json:"closeAction"`
	QuickAmounts []int  `json:"quickAmounts"`
}

func (s *Settings) UnmarshalJSON(b []byte) error {
	type plain Settings
	v := plain{CloseAction: "tray", QuickAmounts: []int{450, 500}}
	if err := json.Unmarshal(b, &v); err != nil {
		return err
	}
	*s = Settings(v)
	return nil
}

type Record struct {
	ID     string `json:"id"`
	Amount int    `json:"amount"`
	Day    string `json:"day"`
	At     string `json:"at"`
}
type Data struct {
	Version  int            `json:"version"`
	Settings Settings       `json:"settings"`
	Goals    map[string]int `json:"goals"`
	Records  []Record       `json:"records"`
	Revision int64          `json:"revision"`
}

var recordID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)
var zone = time.FixedZone("Asia/Shanghai", 8*3600)

func Today() string { return time.Now().In(zone).Format("2006-01-02") }
func Fresh() Data {
	return Data{Version: 1, Settings: Settings{2000, 60, true, "center", "08:00", "22:00", true, false, "tray", []int{450, 500}}, Goals: map[string]int{Today(): 2000}, Records: []Record{}}
}
func Date(s string) bool {
	t, e := time.Parse("2006-01-02", s)
	return e == nil && t.Format("2006-01-02") == s
}
func Validate(d Data) error {
	bad := errors.New("数据格式无效或超过范围")
	s := d.Settings
	if (s.CloseAction != "tray" && s.CloseAction != "exit") || len(s.QuickAmounts) != 2 {
		return bad
	}
	for _, amount := range s.QuickAmounts {
		if amount < 1 || amount > 5000 {
			return bad
		}
	}
	if d.Version != 1 || s.Goal < 100 || s.Goal > 10000 || s.Interval < 1 || s.Interval > 240 || (s.Placement != "center" && s.Placement != "corner") || len(d.Goals) == 0 || len(d.Goals) > 20000 || len(d.Records) > 100000 {
		return bad
	}
	for _, v := range []string{s.Start, s.End} {
		if _, e := time.Parse("15:04", v); e != nil || len(v) != 5 {
			return bad
		}
	}
	for day, g := range d.Goals {
		if !Date(day) || day > Today() || g < 100 || g > 10000 {
			return bad
		}
	}
	ids := map[string]bool{}
	for _, r := range d.Records {
		if !recordID.MatchString(r.ID) || ids[r.ID] || r.Amount < 1 || r.Amount > 5000 || !Date(r.Day) || r.Day > Today() {
			return bad
		}
		if _, e := time.Parse(time.RFC3339Nano, r.At); e != nil {
			return bad
		}
		ids[r.ID] = true
	}
	return nil
}
func Decode(b []byte) (Data, error) {
	var d Data
	e := json.Unmarshal(b, &d)
	if e == nil {
		e = Validate(d)
	}
	return d, e
}
func Period(p string, t time.Time) (string, string, error) {
	t = t.In(zone)
	a := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, zone)
	var b time.Time
	switch p {
	case "day":
		b = a.AddDate(0, 0, 1)
	case "week":
		a = a.AddDate(0, 0, -(int(a.Weekday())+6)%7)
		b = a.AddDate(0, 0, 7)
	case "month":
		a = time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, zone)
		b = a.AddDate(0, 1, 0)
	case "year":
		a = time.Date(t.Year(), 1, 1, 0, 0, 0, 0, zone)
		b = a.AddDate(1, 0, 0)
	default:
		return "", "", errors.New("周期必须为 day/week/month/year")
	}
	return a.Format("2006-01-02"), b.Format("2006-01-02"), nil
}
